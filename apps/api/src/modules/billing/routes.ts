import { timingSafeEqual } from "node:crypto";
import { formatMinor, storePurchaseSchema } from "@kafeel/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { html } from "hono/html";
import { z } from "zod";
import type { Db } from "../../db/client";
import { payments } from "../../db/schema";
import { parseJson, parseWith } from "../../lib/http";
import { InvalidWebhook, type PaymentGateway, sandboxSignatureValid } from "../../lib/payments";
import { rateLimit } from "../../lib/rate-limit";
import { InvalidStorePurchase, type StoreBilling } from "../../lib/stores";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { applyPaymentEvent, getBillingStatus, grantFreeAccess, startCheckout } from "./service";
import { applyStorePurchase, claimStorePurchase } from "./store";

const gatewayParam = z.object({ gateway: z.string().max(40) });
const paymentParam = z.object({ id: z.uuid() });

/**
 * Sponsor: GET /me (status, price), POST /checkout (gateway page URL).
 * Gateway: POST /webhook/:gateway (signature checked by the adapter).
 * Sandbox only: GET/POST /sandbox/:id, a fake hosted payment page.
 * In-app subscriptions: POST /store/purchases (sponsor's app), and the stores'
 * server notifications at /store/apple/notifications and
 * /store/google/notifications?token=... (Pub/Sub push).
 */
export function billingRoutes(
  db: Db,
  auth: Auth,
  gateway: PaymentGateway | null,
  sandboxSecret: string,
  stores: StoreBilling | null = null,
  freeAccess = false,
) {
  const sponsor = requireUser(auth, ["sponsor"]);
  const checkoutLimit = rateLimit({
    windowMs: 10 * 60_000,
    max: 10,
    keyOf: (c) => (c.get("user") as { id: string } | undefined)?.id,
  });

  const storeLimit = rateLimit({
    windowMs: 60_000,
    max: 20,
    keyOf: (c) => (c.get("user") as { id: string } | undefined)?.id,
  });

  async function handleWebhook(req: Request) {
    if (!gateway) return null;
    const event = await gateway.parseWebhook(req);
    if (event) await applyPaymentEvent(db, gateway.name, event);
    return event;
  }

  const app = new Hono<{ Variables: AuthVariables }>()
    .get("/me", sponsor, async (c) => {
      if (freeAccess) await grantFreeAccess(db, c.var.user.id);
      return c.json(await getBillingStatus(db, gateway, c.var.user.id, stores));
    })
    .post("/store/purchases", sponsor, storeLimit, async (c) => {
      const input = await parseJson(c, storePurchaseSchema);
      await claimStorePurchase(db, stores, c.var.user.id, input);
      return c.json(await getBillingStatus(db, gateway, c.var.user.id, stores));
    })
    .post("/store/apple/notifications", async (c) => {
      if (!stores?.apple) return c.json({ error: "not_found" }, 404);
      const body = (await c.req.json().catch(() => null)) as { signedPayload?: unknown } | null;
      if (typeof body?.signedPayload !== "string") return c.json({ error: "bad_request" }, 400);
      try {
        const purchase = await stores.apple.verifyNotification(body.signedPayload);
        if (purchase && purchase.productId === stores.productId) {
          await applyStorePurchase(db, purchase, null);
        }
      } catch (err) {
        if (err instanceof InvalidStorePurchase) return c.json({ error: "invalid_signature" }, 401);
        throw err;
      }
      return c.json({ ok: true });
    })
    .post("/store/google/notifications", async (c) => {
      const google = stores?.google;
      if (!google) return c.json({ error: "not_found" }, 404);
      if (!secretMatches(c.req.query("token") ?? "", google.notificationToken)) {
        return c.json({ error: "unauthorized" }, 401);
      }
      const body = (await c.req.json().catch(() => null)) as {
        message?: { data?: string };
      } | null;
      let note: { subscriptionNotification?: { purchaseToken?: string } } = {};
      try {
        note = JSON.parse(Buffer.from(body?.message?.data ?? "", "base64").toString("utf8"));
      } catch {
        return c.json({ ok: true }); // Not ours to retry: Pub/Sub would resend forever.
      }
      const token = note.subscriptionNotification?.purchaseToken;
      if (token) {
        try {
          const purchase = await google.getSubscription(token);
          if (purchase.productId === stores.productId) {
            const recorded = await applyStorePurchase(db, purchase, null);
            // The app may have closed before sending the purchase: acknowledge
            // here too, or Google refunds it after 3 days. A failure returns
            // 500, so Pub/Sub retries the notification.
            if (recorded && purchase.active && !purchase.acknowledged) {
              await google.acknowledge(purchase.productId, token);
            }
          }
        } catch (err) {
          if (!(err instanceof InvalidStorePurchase)) throw err;
        }
      }
      return c.json({ ok: true });
    })
    .post("/checkout", sponsor, checkoutLimit, async (c) => {
      return c.json(await startCheckout(db, gateway, c.var.user), 201);
    })
    .post("/webhook/:gateway", async (c) => {
      const { gateway: name } = parseWith(gatewayParam, c.req.param());
      if (!gateway || gateway.name !== name) return c.json({ error: "not_found" }, 404);
      try {
        await handleWebhook(c.req.raw);
      } catch (err) {
        if (err instanceof InvalidWebhook) return c.json({ error: "invalid_signature" }, 401);
        throw err;
      }
      return c.json({ ok: true });
    });

  if (gateway?.name === "sandbox") {
    app
      .get("/sandbox/:id", async (c) => {
        const { id } = parseWith(paymentParam, c.req.param());
        const sig = c.req.query("sig") ?? "";
        if (!sandboxSignatureValid(sandboxSecret, id, sig)) return c.text("Invalid link", 403);
        const [p] = await db.select().from(payments).where(eq(payments.id, id));
        if (!p) return c.text("Not found", 404);
        return c.html(
          page(
            "Test payment",
            html`<p>Sandbox: no real money.</p>
              <p class="amount">${formatMinor(p.amountMinor, p.currency)} ${p.currency}</p>
              ${
                p.status === "pending"
                  ? html`<form method="post">
                      <input type="hidden" name="paymentId" value="${id}" />
                      <input type="hidden" name="sig" value="${sig}" />
                      <button name="outcome" value="pay">Pay</button>
                      <button name="outcome" value="fail" class="secondary">Fail</button>
                    </form>`
                  : html`<p>Status: ${p.status}</p>`
              }`,
          ),
        );
      })
      .post("/sandbox/:id", async (c) => {
        try {
          const event = await handleWebhook(c.req.raw);
          return c.html(
            page(
              event?.status === "succeeded" ? "Paid" : "Payment failed",
              html`<p>You can go back to the app now.</p>`,
            ),
          );
        } catch (err) {
          if (err instanceof InvalidWebhook) return c.text("Invalid link", 403);
          throw err;
        }
      });
  }
  return app;
}

function secretMatches(got: string, want: string) {
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return want.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function page(title: string, body: unknown) {
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title}</title>
        <style>
          body { font-family: system-ui, sans-serif; max-width: 420px; margin: 48px auto; padding: 0 16px; }
          .amount { font-size: 28px; font-weight: 700; }
          button { display: block; width: 100%; padding: 14px; margin: 8px 0; border: 0; border-radius: 12px;
            background: #0f766e; color: #fff; font-size: 16px; }
          button.secondary { background: #f4f4f5; color: #18181b; }
        </style>
      </head>
      <body>
        <h1>${title}</h1>
        ${body}
      </body>
    </html>`;
}
