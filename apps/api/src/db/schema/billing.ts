import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { timestamps } from "./_columns";
import { users } from "./auth";

/**
 * Tables owned by the billing module (stage 5). They exist from stage 2 because
 * the admin app shows subscription status and payments and sets the plan's
 * price and duration (contract annex A-5).
 *
 * Amounts are integers in the currency's minor unit (JOD: fils, 1 JOD = 1000).
 */
export const plans = pgTable(
  "plans",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Only one plan is active at a time; new subscriptions use it. */
    active: boolean().notNull().default(true),
    priceMinor: integer().notNull(),
    currency: text().notNull().default("JOD"),
    durationDays: integer().notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("plans_one_active").on(t.active).where(sql`${t.active}`)],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid().primaryKey().defaultRandom(),
    sponsorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planId: uuid().references(() => plans.id, { onDelete: "set null" }),
    status: text({ enum: ["active", "cancelled"] })
      .notNull()
      .default("active"),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    /**
     * In-app subscriptions (decision 0005): which store, and its stable id
     * (Apple originalTransactionId, Google purchase token). The store renews
     * them, so the row's endsAt follows the store's expiry. Null for payments
     * through the web gateway.
     */
    store: text({ enum: ["apple", "google"] }),
    storeRef: text(),
    /** "Production", "Sandbox" (Apple review, TestFlight) or "Test" (Play testers). */
    storeEnvironment: text(),
    /** signedAt of the store state last applied (see StorePurchase.signedAt). */
    storeSignedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("subscriptions_sponsor_id_idx").on(t.sponsorId, t.endsAt),
    uniqueIndex("subscriptions_store_ref_idx").on(t.store, t.storeRef),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid().primaryKey().defaultRandom(),
    sponsorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subscriptionId: uuid().references(() => subscriptions.id, { onDelete: "set null" }),
    /** The plan the sponsor was charged for; its duration is what the payment buys. */
    planId: uuid().references(() => plans.id, { onDelete: "set null" }),
    amountMinor: integer().notNull(),
    currency: text().notNull(),
    status: text({ enum: ["pending", "succeeded", "failed", "refunded"] }).notNull(),
    gateway: text().notNull(),
    /** The gateway's own reference, for reconciliation. */
    gatewayRef: text(),
    paidAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("payments_sponsor_id_idx").on(t.sponsorId),
    uniqueIndex("payments_gateway_ref_idx").on(t.gateway, t.gatewayRef),
  ],
);
