import { formatMinor } from "@kafeel/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { html } from "hono/html";
import { z } from "zod";
import type { Db } from "../../db/client";
import { payments } from "../../db/schema";
import { parseWith } from "../../lib/http";
import { InvalidWebhook, type PaymentGateway, sandboxSignatureValid } from "../../lib/payments";
import { rateLimit } from "../../lib/rate-limit";
import type { Auth } from "../auth/auth";
import { type AuthVariables, requireUser } from "../auth/middleware";
import { applyPaymentEvent, getBillingStatus, startCheckout } from "./service";

const gatewayParam = z.object({ gateway: z.string().max(40) });
const paymentParam = z.object({ id: z.uuid() });

/**
 * Sponsor: GET /me (status, price), POST /checkout (gateway page URL).
 * Gateway: POST /webhook/:gateway (signature checked by the adapter).
 * Sandbox only: GET/POST /sandbox/:id, a fake hosted payment page.
 */
export function billingRoutes(
  db: Db,
  auth: Auth,
  gateway: PaymentGateway | null,
  sandboxSecret: string,
) {
  const sponsor = requireUser(auth, ["sponsor"]);
  const checkoutLimit = rateLimit({
    windowMs: 10 * 60_000,
    max: 10,
    keyOf: (c) => (c.get("user") as { id: string } | undefined)?.id,
  });

  async function handleWebhook(req: Request) {
    if (!gateway) return null;
    const event = await gateway.parseWebhook(req);
    if (event) await applyPaymentEvent(db, gateway.name, event);
    return event;
  }

  const app = new Hono<{ Variables: AuthVariables }>()
    .get("/me", sponsor, async (c) => c.json(await getBillingStatus(db, gateway, c.var.user.id)))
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
