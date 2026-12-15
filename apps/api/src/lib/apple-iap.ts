import {
  Environment,
  type JWSTransactionDecodedPayload,
  SignedDataVerifier,
} from "@apple/app-store-server-library";
import { type AppleStore, InvalidStorePurchase, type StorePurchase } from "./stores";

/** Apple's root certificates, which every App Store signature chains up to. */
const APPLE_ROOTS = [
  "https://www.apple.com/certificateauthority/AppleRootCA-G3.cer",
  "https://www.apple.com/certificateauthority/AppleRootCA-G2.cer",
  "https://www.apple.com/certificateauthority/AppleIncRootCertificate.cer",
];

async function downloadRoots(): Promise<Buffer[]> {
  return Promise.all(
    APPLE_ROOTS.map(async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`could not download ${url}: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    }),
  );
}

type Config = {
  bundleId: string;
  /** The app's Apple ID (App Store Connect → App Information), needed for production. */
  appAppleId: number;
  /** For tests; by default Apple's roots are downloaded once on first use. */
  rootCertificates?: Buffer[];
  /** For tests: skip the online revocation check of the certificate chain. */
  onlineChecks?: boolean;
};

/**
 * StoreKit 2 transactions and App Store Server Notifications V2, verified with
 * Apple's library (certificate chain to Apple's root, bundle id, environment).
 * Production and Sandbox are both accepted: App Review and TestFlight buy in
 * the sandbox against the production server. The environment is stored.
 */
export function createAppleStore(config: Config): AppleStore {
  let verifiers: Promise<SignedDataVerifier[]> | null = null;
  const getVerifiers = () => {
    verifiers ??= (async () => {
      const roots = config.rootCertificates ?? (await downloadRoots());
      const online = config.onlineChecks ?? true;
      return [Environment.PRODUCTION, Environment.SANDBOX].map(
        (env) => new SignedDataVerifier(roots, online, env, config.bundleId, config.appAppleId),
      );
    })().catch((err) => {
      verifiers = null;
      throw err;
    });
    return verifiers;
  };

  async function tryEach<T>(verify: (v: SignedDataVerifier) => Promise<T>): Promise<T> {
    let last: unknown;
    for (const v of await getVerifiers()) {
      try {
        return await verify(v);
      } catch (err) {
        last = err;
      }
    }
    throw new InvalidStorePurchase(`apple verification failed: ${String(last)}`);
  }

  return {
    async verifyTransaction(jws) {
      const tx = await tryEach((v) => v.verifyAndDecodeTransaction(jws));
      return toPurchase(tx);
    },
    async verifyNotification(signedPayload) {
      const n = await tryEach((v) => v.verifyAndDecodeNotification(signedPayload));
      const signed = n.data?.signedTransactionInfo;
      if (!signed) return null;
      const tx = await tryEach((v) => v.verifyAndDecodeTransaction(signed));
      if (!tx.expiresDate) return null;
      // Billing grace period: Apple keeps service on until the grace deadline,
      // which only the renewal info carries (DID_FAIL_TO_RENEW / GRACE_PERIOD).
      const renewal = n.data?.signedRenewalInfo;
      const info = renewal ? await tryEach((v) => v.verifyAndDecodeRenewalInfo(renewal)) : null;
      return toPurchase(tx, n.signedDate, info?.gracePeriodExpiresDate);
    },
  };
}

function toPurchase(
  tx: JWSTransactionDecodedPayload,
  notifiedAt?: number,
  graceEndsAt?: number,
): StorePurchase {
  if (!tx.originalTransactionId || !tx.productId || !tx.expiresDate) {
    throw new InvalidStorePurchase("not an auto-renewable subscription transaction");
  }
  const revoked = tx.revocationDate ? new Date(tx.revocationDate) : null;
  const expires = new Date(Math.max(tx.expiresDate, graceEndsAt ?? 0));
  return {
    store: "apple",
    ref: tx.originalTransactionId,
    productId: tx.productId,
    expiresAt: revoked && revoked < expires ? revoked : expires,
    periodEndsAt: expires,
    active: !revoked,
    accountId: tx.appAccountToken ?? null,
    environment: String(tx.environment ?? "Production"),
    // Missing dates count as oldest, so they never win over a dated state.
    signedAt: new Date(Math.max(tx.signedDate ?? 0, notifiedAt ?? 0)),
  };
}
