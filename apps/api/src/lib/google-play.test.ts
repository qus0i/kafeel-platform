import { generateKeyPairSync } from "node:crypto";
import { expect, it } from "vitest";
import { createGooglePlay } from "./google-play";
import { InvalidStorePurchase } from "./stores";

it("signs in with the service account, reads subscriptionsv2 and acknowledges", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url === "https://oauth2.googleapis.com/token") {
      return Response.json({ access_token: "at-1", expires_in: 3600 });
    }
    if (url.includes("/subscriptionsv2/tokens/good")) {
      return Response.json({
        subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
        acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
        testPurchase: {},
        externalAccountIdentifiers: { obfuscatedExternalAccountId: "user-1" },
        lineItems: [{ productId: "kafeel_sponsor_monthly", expiryTime: "2030-01-01T00:00:00Z" }],
      });
    }
    if (url.includes(":acknowledge")) return new Response("{}", { status: 200 });
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;

  const play = createGooglePlay({
    packageName: "com.kafeel.sponsor",
    serviceAccount: {
      client_email: "svc@example.iam.gserviceaccount.com",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    },
    notificationToken: "x".repeat(24),
    fetch: fake,
  });

  const sub = await play.getSubscription("good");
  expect(sub).toMatchObject({
    store: "google",
    ref: "good",
    productId: "kafeel_sponsor_monthly",
    active: true,
    accountId: "user-1",
    environment: "Test",
    acknowledged: false,
  });
  expect(sub.expiresAt.toISOString()).toBe("2030-01-01T00:00:00.000Z");
  const assertion = new URLSearchParams(String(calls[0]?.init.body)).get("assertion") ?? "";
  const claims = JSON.parse(Buffer.from(assertion.split(".")[1] ?? "", "base64url").toString());
  expect(claims).toMatchObject({
    iss: "svc@example.iam.gserviceaccount.com",
    scope: "https://www.googleapis.com/auth/androidpublisher",
  });
  const headers = (calls[1]?.init.headers ?? {}) as Record<string, string>;
  expect(headers.authorization).toBe("Bearer at-1");

  await play.acknowledge("kafeel_sponsor_monthly", "good");
  expect(calls.at(-1)?.url).toContain(
    "/applications/com.kafeel.sponsor/purchases/subscriptions/kafeel_sponsor_monthly/tokens/good:acknowledge",
  );
  // The access token is reused.
  expect(calls.filter((c) => c.url.includes("oauth2")).length).toBe(1);

  await expect(play.getSubscription("bad")).rejects.toBeInstanceOf(InvalidStorePurchase);
});
