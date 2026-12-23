import type { BillingStatus, CheckoutResponse } from "@kafeel/shared";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client";
import { payments, plans, subscriptions } from "../../db/schema";
import { emit } from "../../lib/events";
import { ApiError, conflict } from "../../lib/http";
import type { GatewayEvent, PaymentGateway } from "../../lib/payments";
import type { StoreBilling } from "../../lib/stores";
import { activeStoreOf } from "./store";

/** End of the sponsor's paid time (latest active subscription), or null. */
export async function paidUntil(db: Db | Tx, sponsorId: string): Promise<Date | null> {
  const [row] = await db
    .select({ endsAt: sql<Date | null>`max(${subscriptions.endsAt})` })
    .from(subscriptions)
    .where(and(eq(subscriptions.sponsorId, sponsorId), eq(subscriptions.status, "active")));
  return row?.endsAt ? new Date(row.endsAt) : null;
}

/** True while the sponsor has paid time left (annex A-7: stops at expiry, no job needed). */
export async function hasActiveSubscription(db: Db | Tx, sponsorId: string) {
  const [row] = await db
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.sponsorId, sponsorId),
        eq(subscriptions.status, "active"),
        gt(subscriptions.endsAt, sql`now()`),
      ),
    )
    .limit(1);
  return Boolean(row);
}

const FREE_ACCESS_DAYS = 30;

/**
 * Trial servers only (BILLING_GATEWAY=free, refused in production): a sponsor
 * without paid time gets a subscription, so every other check works unchanged.
 * The app's home screen asks for the billing status first, which calls this.
 */
export async function grantFreeAccess(db: Db, sponsorId: string) {
  if (await hasActiveSubscription(db, sponsorId)) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${sponsorId}`}))`);
    if (await hasActiveSubscription(tx, sponsorId)) return;
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + FREE_ACCESS_DAYS * 24 * 60 * 60 * 1000);
    await tx.insert(subscriptions).values({ sponsorId, startsAt, endsAt });
  });
}

async function activePlan(db: Db | Tx) {
  const [row] = await db.select().from(plans).where(eq(plans.active, true)).limit(1);
  return row ?? null;
}

export async function getBillingStatus(
  db: Db,
  gateway: PaymentGateway | null,
  sponsorId: string,
  stores: StoreBilling | null = null,
): Promise<BillingStatus> {
  const [endsAt, plan, managedBy] = await Promise.all([
    paidUntil(db, sponsorId),
    activePlan(db),
    activeStoreOf(db, sponsorId),
  ]);
  return {
    status: !endsAt ? "none" : endsAt > new Date() ? "active" : "expired",
    endsAt: endsAt?.toISOString() ?? null,
    plan: plan
      ? { priceMinor: plan.priceMinor, currency: plan.currency, durationDays: plan.durationDays }
      : null,
    canPay: Boolean(gateway && plan),
    store:
      stores && (stores.apple || stores.google)
        ? {
            productId: stores.productId,
            apple: Boolean(stores.apple),
            google: Boolean(stores.google),
          }
        : null,
    managedBy,
  };
}

/**
 * Starts a payment for the current plan and returns the gateway's page. Paying
 * early is allowed: the new period starts when the current one ends.
 */
export async function startCheckout(
  db: Db,
  gateway: PaymentGateway | null,
  sponsor: { id: string; email: string },
): Promise<CheckoutResponse> {
  if (!gateway) throw new ApiError(503, "payments_unavailable");
  const plan = await activePlan(db);
  if (!plan) throw conflict("no_plan");
  const [payment] = await db
    .insert(payments)
    .values({
      sponsorId: sponsor.id,
      planId: plan.id,
      amountMinor: plan.priceMinor,
      currency: plan.currency,
      status: "pending",
      gateway: gateway.name,
    })
    .returning({ id: payments.id });
  if (!payment) throw new Error("insert failed");
  const checkout = await gateway.createCheckout({
    paymentId: payment.id,
    amountMinor: plan.priceMinor,
    currency: plan.currency,
    description: `Subscription, ${plan.durationDays} days`,
    customerEmail: sponsor.email,
  });
  if (checkout.ref) {
    await db.update(payments).set({ gatewayRef: checkout.ref }).where(eq(payments.id, payment.id));
  }
  return { paymentId: payment.id, url: checkout.url };
}

/**
 * Applies a verified gateway event. Idempotent: gateways retry webhooks, and a
 * payment only ever moves out of "pending" once. A success adds the plan's
 * duration after the sponsor's current paid time (or from now).
 */
export async function applyPaymentEvent(db: Db, gatewayName: string, event: GatewayEvent) {
  const result = await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.id, event.paymentId), eq(payments.gateway, gatewayName)))
      .for("update");
    if (!payment) return null;
    if (payment.status !== "pending") return null;

    const amountMatches =
      (event.amountMinor === undefined || event.amountMinor === payment.amountMinor) &&
      (event.currency === undefined || event.currency.toUpperCase() === payment.currency);
    if (event.status !== "succeeded" || !amountMatches) {
      if (!amountMatches) console.error("[billing] amount mismatch", payment.id, event);
      await tx
        .update(payments)
        .set({ status: "failed", gatewayRef: event.ref ?? payment.gatewayRef })
        .where(eq(payments.id, payment.id));
      return null;
    }

    // One sponsor's payments extend one timeline: serialize them.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`billing:${payment.sponsorId}`}))`,
    );
    const [plan] = payment.planId
      ? await tx.select().from(plans).where(eq(plans.id, payment.planId))
      : [];
    const durationDays = plan?.durationDays ?? (await activePlan(tx))?.durationDays;
    if (!durationDays) throw new Error(`no plan for payment ${payment.id}`);

    const now = new Date();
    const current = await paidUntil(tx, payment.sponsorId);
    const startsAt = current && current > now ? current : now;
    const endsAt = new Date(startsAt.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const [sub] = await tx
      .insert(subscriptions)
      .values({ sponsorId: payment.sponsorId, planId: payment.planId, startsAt, endsAt })
      .returning({ id: subscriptions.id });
    await tx
      .update(payments)
      .set({
        status: "succeeded",
        paidAt: now,
        subscriptionId: sub?.id,
        gatewayRef: event.ref ?? payment.gatewayRef,
      })
      .where(eq(payments.id, payment.id));
    return { sponsorId: payment.sponsorId, endsAt };
  });
  if (result) void emit("subscriptionActivated", result);
  return result;
}
