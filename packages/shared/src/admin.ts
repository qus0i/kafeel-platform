import { z } from "zod";

export const subscriptionStatusSchema = z.enum(["active", "expired", "none"]);
export type SubscriptionStatus = z.infer<typeof subscriptionStatusSchema>;

/** Dashboard numbers (contract annex A-5, acceptance test 9). */
export const adminStatsSchema = z.object({
  sponsors: z.object({
    total: z.number().int(),
    active: z.number().int(),
    expired: z.number().int(),
    none: z.number().int(),
    suspended: z.number().int(),
  }),
  workers: z.object({
    total: z.number().int(),
    linked: z.number().int(),
  }),
});
export type AdminStats = z.infer<typeof adminStatsSchema>;

export const adminSponsorSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  createdAt: z.iso.datetime(),
  suspended: z.boolean(),
  subscription: z.object({
    status: subscriptionStatusSchema,
    endsAt: z.iso.datetime().nullable(),
  }),
  workerCount: z.number().int(),
});
export type AdminSponsor = z.infer<typeof adminSponsorSchema>;

export const adminSponsorListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: subscriptionStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type AdminSponsorListQuery = z.input<typeof adminSponsorListQuerySchema>;

export const ADMIN_PAGE_SIZE = 25;

export const adminSponsorListSchema = z.object({
  items: z.array(adminSponsorSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type AdminSponsorList = z.infer<typeof adminSponsorListSchema>;

export const paymentSchema = z.object({
  id: z.uuid(),
  amountMinor: z.number().int(),
  currency: z.string(),
  status: z.enum(["pending", "succeeded", "failed", "refunded"]),
  paidAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Payment = z.infer<typeof paymentSchema>;

export const adminSponsorDetailSchema = adminSponsorSchema.extend({
  workers: z.array(z.object({ id: z.uuid(), name: z.string(), linkedAt: z.iso.datetime() })),
  payments: z.array(paymentSchema),
});
export type AdminSponsorDetail = z.infer<typeof adminSponsorDetailSchema>;

/** The subscription plan the admin sets: price and duration (annex A-5). */
export const planSchema = z.object({
  priceMinor: z.number().int().min(0).max(100_000_000),
  currency: z.string().length(3).toUpperCase(),
  durationDays: z.number().int().min(1).max(3660),
});
export type Plan = z.infer<typeof planSchema>;

export const planResponseSchema = z.object({ plan: planSchema.nullable() });
export type PlanResponse = z.infer<typeof planResponseSchema>;
