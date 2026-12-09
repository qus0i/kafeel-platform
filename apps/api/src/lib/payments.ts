import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The client picks the real payment gateway (contract 8.3, annex A-7: one
 * gateway). Everything gateway-specific lives behind this interface, so adding
 * it means one adapter file; the billing module never changes. Card details
 * stay on the gateway's own hosted page.
 */
export type GatewayEvent = {
  paymentId: string;
  /** The gateway's own reference, stored for reconciliation. */
  ref: string | null;
  status: "succeeded" | "failed";
  /** What the gateway says was charged, when it says; checked against the payment. */
  amountMinor?: number;
  currency?: string;
};

export type PaymentGateway = {
  name: string;
  createCheckout(input: {
    paymentId: string;
    amountMinor: number;
    currency: string;
    description: string;
    customerEmail: string;
  }): Promise<{ url: string; ref: string | null }>;
  /** Verifies a webhook (signature) and returns the event; throws if it is not genuine. */
  parseWebhook(req: Request): Promise<GatewayEvent | null>;
};

export class InvalidWebhook extends Error {}

/**
 * Stand-in gateway for development and staging: a page on the API itself with
 * "Pay" and "Fail" buttons, signed so nobody can complete someone else's
 * payment. Refused in production (see env.ts).
 */
export function sandboxGateway(apiUrl: string, secret: string): PaymentGateway {
  return {
    name: "sandbox",
    async createCheckout({ paymentId }) {
      return {
        url: `${apiUrl}/v1/billing/sandbox/${paymentId}?sig=${sandboxSignature(secret, paymentId)}`,
        ref: `sandbox_${paymentId}`,
      };
    },
    async parseWebhook(req) {
      const form = await req.formData();
      const paymentId = String(form.get("paymentId") ?? "");
      const sig = String(form.get("sig") ?? "");
      const outcome = String(form.get("outcome") ?? "");
      if (!paymentId || !sandboxSignatureValid(secret, paymentId, sig))
        throw new InvalidWebhook("bad signature");
      return {
        paymentId,
        ref: `sandbox_${paymentId}`,
        status: outcome === "pay" ? "succeeded" : "failed",
      };
    },
  };
}

const sandboxSignature = (secret: string, paymentId: string) =>
  createHmac("sha256", secret).update(`sandbox:${paymentId}`).digest("base64url");

/** Checks the signature on a sandbox checkout link or form. */
export function sandboxSignatureValid(secret: string, paymentId: string, sig: string) {
  const want = Buffer.from(sandboxSignature(secret, paymentId));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
