import { z } from "zod";
import { planSchema, subscriptionStatusSchema } from "./admin";

/**
 * Sponsor subscription (annex A-7): paid through the client's payment gateway,
 * activated automatically when the payment succeeds, stopped when it ends.
 */
export const billingStatusSchema = z.object({
  status: subscriptionStatusSchema,
  /** When the paid time runs out; null if never subscribed. */
  endsAt: z.iso.datetime().nullable(),
  /** The current price and duration; null until the admin sets a plan. */
  plan: planSchema.nullable(),
  /** False while no gateway is configured: the app then hides the pay button. */
  canPay: z.boolean(),
  /**
   * In-app subscription (decision 0005): the product id, the same in both
   * stores, and which stores the server can verify. Null when neither is set up.
   */
  store: z.object({ productId: z.string(), apple: z.boolean(), google: z.boolean() }).nullable(),
  /** The store the current paid time comes from, so the app can offer "Manage subscription". */
  managedBy: z.enum(["apple", "google"]).nullable(),
});
export type BillingStatus = z.infer<typeof billingStatusSchema>;

export const checkoutResponseSchema = z.object({
  paymentId: z.uuid(),
  /** The gateway's hosted payment page; card details never pass through the app or API. */
  url: z.string(),
});
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

/** POST /v1/billing/store/purchases: what the store gave the app after a purchase or restore. */
export const storePurchaseSchema = z.object({
  platform: z.enum(["ios", "android"]),
  /** iOS: the StoreKit 2 signed transaction (JWS). Android: the purchase token. */
  token: z.string().min(1).max(20_000),
});
export type StorePurchaseInput = z.infer<typeof storePurchaseSchema>;
