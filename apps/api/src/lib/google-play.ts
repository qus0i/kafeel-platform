import { createSign } from "node:crypto";
import { type GoogleStore, InvalidStorePurchase } from "./stores";

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

type Config = {
  packageName: string;
  /** The service account JSON key with access to the app in Play Console. */
  serviceAccount: ServiceAccount;
  notificationToken: string;
  fetch?: typeof fetch;
};

const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
/** States in which the subscriber has paid time (CANCELED: auto-renew off, still paid). */
const PAID_STATES = new Set([
  "SUBSCRIPTION_STATE_ACTIVE",
  "SUBSCRIPTION_STATE_CANCELED",
  "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
]);

type SubscriptionV2 = {
  subscriptionState?: string;
  acknowledgementState?: string;
  testPurchase?: unknown;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: { productId?: string; expiryTime?: string }[];
};

/**
 * Google Play Developer API (subscriptionsv2), signed in with a service
 * account (OAuth JWT bearer, RS256 with node:crypto; no SDK needed).
 */
export function createGooglePlay(config: Config): GoogleStore {
  const http = config.fetch ?? fetch;
  let token: { value: string; until: number } | null = null;

  async function accessToken() {
    if (token && token.until > Date.now() + 60_000) return token.value;
    const sa = config.serviceAccount;
    const aud = sa.token_uri ?? "https://oauth2.googleapis.com/token";
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
      iss: sa.client_email,
      scope: SCOPE,
      aud,
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
    const res = await http(aud, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`google token request failed: ${res.status}`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: body.access_token, until: Date.now() + body.expires_in * 1000 };
    return token.value;
  }

  async function call(path: string, init: RequestInit = {}) {
    return http(`${API}/${encodeURIComponent(config.packageName)}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${await accessToken()}`, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
    });
  }

  return {
    notificationToken: config.notificationToken,
    async getSubscription(purchaseToken) {
      const res = await call(
        `/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
      );
      if (res.status === 400 || res.status === 404 || res.status === 410) {
        throw new InvalidStorePurchase(`google: unknown purchase token (${res.status})`);
      }
      if (!res.ok) throw new Error(`google subscriptionsv2 failed: ${res.status}`);
      const sub = (await res.json()) as SubscriptionV2;
      const item = sub.lineItems?.[0];
      if (!item?.productId || !item.expiryTime) {
        throw new InvalidStorePurchase("google: subscription without a line item");
      }
      const expires = new Date(item.expiryTime);
      const active = PAID_STATES.has(sub.subscriptionState ?? "");
      return {
        store: "google",
        ref: purchaseToken,
        productId: item.productId,
        // Revoked or on hold: paid time ends now even if the period had time left.
        expiresAt: active || expires < new Date() ? expires : new Date(),
        // Play reports the whole subscription, always its latest period.
        periodEndsAt: expires,
        active,
        accountId: sub.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? null,
        environment: sub.testPurchase ? "Test" : "Production",
        // subscriptionsv2 is the live state, so it is as fresh as this read.
        signedAt: new Date(),
        acknowledged: sub.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
      };
    },
    async acknowledge(productId, purchaseToken) {
      const res = await call(
        `/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
        { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
      );
      if (!res.ok && res.status !== 409)
        throw new Error(`google acknowledge failed: ${res.status}`);
    },
  };
}
