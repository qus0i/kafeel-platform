import { expect, it } from "vitest";
import { on } from "../../lib/events";
import { describeDb, useTestApp } from "../../test/harness";

const DAY = 24 * 60 * 60 * 1000;
const PRODUCT = "kafeel_sponsor_monthly";

describeDb("in-app subscriptions", () => {
  const t = useTestApp();

  const purchase = (
    store: "apple" | "google",
    ref: string,
    accountId: string | null,
    expiresAt = new Date(Date.now() + 30 * DAY),
    signedAt = new Date(),
  ) => ({
    store,
    ref,
    productId: PRODUCT,
    expiresAt,
    active: true,
    accountId,
    environment: "Sandbox",
    signedAt,
    periodEndsAt: expiresAt,
  });

  it("an iPhone purchase activates the sponsor and a renewal notification extends it", async () => {
    const sponsor = await t.signUp("Apple Buyer", {}, { paid: false });
    const before = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(before.body).toMatchObject({
      status: "none",
      managedBy: null,
      store: { productId: PRODUCT, apple: true, google: true },
    });
    const locked = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    expect(locked.status).toBe(402);

    const activated: unknown[] = [];
    const off = on("subscriptionActivated", async (e) => {
      activated.push(e);
    });
    t.storeFake.apple.set("jws-1", purchase("apple", "orig-1", sponsor.id));
    const res = await t.call("POST", "/v1/billing/store/purchases", {
      cookie: sponsor.cookie,
      body: { platform: "ios", token: "jws-1" },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "active", managedBy: "apple" });
    expect((await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie })).status).toBe(
      201,
    );

    // Sending the same transaction again (restore) changes nothing.
    await t.call("POST", "/v1/billing/store/purchases", {
      cookie: sponsor.cookie,
      body: { platform: "ios", token: "jws-1" },
    });
    off();
    expect(activated).toHaveLength(1);

    // DID_RENEW: same original transaction, later expiry.
    const renewed = new Date(Date.now() + 60 * DAY);
    t.storeFake.apple.set(
      "notif-1",
      purchase("apple", "orig-1", sponsor.id, renewed, new Date(Date.now() + 1000)),
    );
    const n = await t.app.request("/v1/billing/store/apple/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ signedPayload: "notif-1" }),
    });
    expect(n.status).toBe(200);
    const after = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(new Date(after.body.endsAt).getTime()).toBe(renewed.getTime());

    // REFUND of the first period after the renewal: the renewed period stays paid.
    const firstPeriod = purchase("apple", "orig-1", sponsor.id, new Date(Date.now() - 1000));
    t.storeFake.apple.set("notif-old-refund", {
      ...firstPeriod,
      periodEndsAt: new Date(Date.now() + 30 * DAY),
      active: false,
      signedAt: new Date(Date.now() + 1500),
    });
    await t.app.request("/v1/billing/store/apple/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ signedPayload: "notif-old-refund" }),
    });
    const stillPaid = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(new Date(stillPaid.body.endsAt).getTime()).toBe(renewed.getTime());

    // REFUND of the current period: revoked now, access ends.
    t.storeFake.apple.set("notif-2", {
      ...purchase(
        "apple",
        "orig-1",
        sponsor.id,
        new Date(Date.now() - 1000),
        new Date(Date.now() + 2000),
      ),
      periodEndsAt: renewed,
      active: false,
    });
    await t.app.request("/v1/billing/store/apple/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ signedPayload: "notif-2" }),
    });
    const refunded = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(refunded.body.status).toBe("expired");

    // Replaying the original (older) signed purchase does not undo the refund,
    // and neither does a late renewal notification.
    await t.call("POST", "/v1/billing/store/purchases", {
      cookie: sponsor.cookie,
      body: { platform: "ios", token: "jws-1" },
    });
    await t.app.request("/v1/billing/store/apple/notifications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ signedPayload: "notif-1" }),
    });
    const replayed = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(replayed.body.status).toBe("expired");
  });

  it("a purchase belongs to one account: another sponsor cannot claim it", async () => {
    const owner = await t.signUp("Owner", {}, { paid: false });
    const other = await t.signUp("Other", {}, { paid: false });
    t.storeFake.apple.set("jws-2", purchase("apple", "orig-2", owner.id));
    const stolen = await t.call("POST", "/v1/billing/store/purchases", {
      cookie: other.cookie,
      body: { platform: "ios", token: "jws-2" },
    });
    expect(stolen.status).toBe(409);
    await t.call("POST", "/v1/billing/store/purchases", {
      cookie: owner.cookie,
      body: { platform: "ios", token: "jws-2" },
    });
    // Purchase without an account id, claimed first by owner, then tried by other.
    t.storeFake.apple.set("jws-3", purchase("apple", "orig-3", null));
    expect(
      (
        await t.call("POST", "/v1/billing/store/purchases", {
          cookie: owner.cookie,
          body: { platform: "ios", token: "jws-3" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await t.call("POST", "/v1/billing/store/purchases", {
          cookie: other.cookie,
          body: { platform: "ios", token: "jws-3" },
        })
      ).status,
    ).toBe(409);
    const invalid = await t.call("POST", "/v1/billing/store/purchases", {
      cookie: owner.cookie,
      body: { platform: "ios", token: "forged" },
    });
    expect(invalid.status).toBe(400);
  });

  it("an Android purchase is acknowledged, and Play notifications need the secret", async () => {
    const sponsor = await t.signUp("Play Buyer", {}, { paid: false });
    t.storeFake.google.set("tok-1", {
      ...purchase("google", "tok-1", sponsor.id),
      acknowledged: false,
    });
    const res = await t.call("POST", "/v1/billing/store/purchases", {
      cookie: sponsor.cookie,
      body: { platform: "android", token: "tok-1" },
    });
    expect(res.body).toMatchObject({ status: "active", managedBy: "google" });
    expect(t.storeFake.acknowledged).toEqual(["tok-1"]);

    const later = new Date(Date.now() + 61 * DAY);
    t.storeFake.google.set("tok-1", {
      ...purchase("google", "tok-1", sponsor.id, later),
      acknowledged: true,
    });
    const message = {
      message: {
        data: Buffer.from(
          JSON.stringify({
            subscriptionNotification: { notificationType: 2, purchaseToken: "tok-1" },
          }),
        ).toString("base64"),
      },
    };
    const denied = await t.app.request("/v1/billing/store/google/notifications?token=wrong", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message),
    });
    expect(denied.status).toBe(401);
    const ok = await t.app.request(
      "/v1/billing/store/google/notifications?token=test-rtdn-token-0123456789abcdef",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(message),
      },
    );
    expect(ok.status).toBe(200);
    const after = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(new Date(after.body.endsAt).getTime()).toBe(later.getTime());

    // Revoked by Google: the whole subscription ends now.
    t.storeFake.google.set("tok-1", {
      ...purchase("google", "tok-1", sponsor.id, new Date(Date.now() - 1000)),
      active: false,
      acknowledged: true,
    });
    await t.app.request(
      "/v1/billing/store/google/notifications?token=test-rtdn-token-0123456789abcdef",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(message),
      },
    );
    const revoked = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(revoked.body.status).toBe("expired");
  });

  it("a notification for a purchase the app never sent links it by the account id", async () => {
    const sponsor = await t.signUp("Offline Buyer", {}, { paid: false });
    t.storeFake.google.set("tok-2", {
      ...purchase("google", "tok-2", sponsor.id),
      acknowledged: false,
    });
    await t.app.request(
      "/v1/billing/store/google/notifications?token=test-rtdn-token-0123456789abcdef",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: {
            data: Buffer.from(
              JSON.stringify({ subscriptionNotification: { purchaseToken: "tok-2" } }),
            ).toString("base64"),
          },
        }),
      },
    );
    const me = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(me.body.status).toBe("active");
    // The app never sent it, so the notification acknowledges it.
    expect(t.storeFake.acknowledged).toEqual(["tok-2"]);
  });
});
