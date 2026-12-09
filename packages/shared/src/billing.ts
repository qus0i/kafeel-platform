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
});
export type BillingStatus = z.infer<typeof billingStatusSchema>;

export const checkoutResponseSchema = z.object({
  paymentId: z.uuid(),
  /** The gateway's hosted payment page; card details never pass through the app or API. */
  url: z.string(),
});
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;
