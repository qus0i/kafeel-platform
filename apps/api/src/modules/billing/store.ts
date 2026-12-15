import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { subscriptions, users } from "../../db/schema";
import { emit } from "../../lib/events";
import { ApiError, badRequest, conflict } from "../../lib/http";
import { InvalidStorePurchase, type StoreBilling, type StorePurchase } from "../../lib/stores";

/**
 * In-app subscriptions (App Store, Google Play). One subscriptions row per
 * store subscription, keyed by its store id; its endsAt follows the store's
 * expiry, so `paidUntil` / `requireSubscription` work unchanged. The store
 * consoles hold the money records; no `payments` row is written.
 */

/**
 * Records a verified store purchase. `sponsorId` is the signed-in sponsor when
 * the app sends the purchase, null for a store notification. A purchase stays
 * with the account that first claimed it, and must match the account id the
 * app attached when buying. Returns whether the purchase is now on an account.
 */
export async function applyStorePurchase(
  db: Db,
  p: StorePurchase,
  sponsorId: string | null,
): Promise<boolean> {
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.store, p.store), eq(subscriptions.storeRef, p.ref)))
      .for("update");

    if (existing) {
      if (sponsorId && existing.sponsorId !== sponsorId) {
        throw conflict("purchase_belongs_to_another_account");
      }
      // A replayed purchase or a late notification is older than what we have.
      if (existing.storeSignedAt && p.signedAt < existing.storeSignedAt) {
        return { recorded: true, activated: null };
      }
      // Apple refunds one period at a time: a refund of an earlier period
      // leaves the newer one paid. Google revocations cover the whole
      // subscription and always apply.
      if (p.store === "apple" && !p.active && p.periodEndsAt < existing.endsAt) {
        return { recorded: true, activated: null };
      }
      await tx
        .update(subscriptions)
        .set({
          endsAt: p.expiresAt,
          status: "active",
          storeEnvironment: p.environment,
          storeSignedAt: p.signedAt,
        })
        .where(eq(subscriptions.id, existing.id));
      return { recorded: true, activated: null };
    }

    // New subscription: the account comes from the app, or for a notification
    // that arrives first, from the account id attached at purchase.
    const owner = sponsorId ?? p.accountId;
    if (!owner) return { recorded: false, activated: null };
    if (p.accountId && p.accountId !== owner) throw conflict("purchase_belongs_to_another_account");
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, owner), eq(users.role, "sponsor")));
    if (!user) return { recorded: false, activated: null };
    // One sponsor's subscriptions form one timeline: serialize with web payments.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${owner}`}))`);
    await tx.insert(subscriptions).values({
      sponsorId: owner,
      startsAt: new Date(),
      endsAt: p.expiresAt,
      store: p.store,
      storeRef: p.ref,
      storeEnvironment: p.environment,
      storeSignedAt: p.signedAt,
    });
    const activated =
      p.active && p.expiresAt > new Date() ? { sponsorId: owner, endsAt: p.expiresAt } : null;
    return { recorded: true, activated };
  });
  if (result.activated) void emit("subscriptionActivated", result.activated);
  return result.recorded;
}

/** POST /v1/billing/store/purchases: the app sends what the store gave it. */
export async function claimStorePurchase(
  db: Db,
  stores: StoreBilling | null,
  sponsorId: string,
  input: { platform: "ios" | "android"; token: string },
) {
  const purchase = await verify(stores, input);
  if (purchase.productId !== stores?.productId) throw badRequest("unknown_product");
  await applyStorePurchase(db, purchase, sponsorId);
  if (input.platform === "android" && stores?.google && !purchase.acknowledged) {
    await stores.google.acknowledge(purchase.productId, input.token);
  }
}

async function verify(
  stores: StoreBilling | null,
  input: { platform: "ios" | "android"; token: string },
): Promise<StorePurchase & { acknowledged?: boolean }> {
  const store = input.platform === "ios" ? stores?.apple : stores?.google;
  if (!stores || !store) throw new ApiError(503, "store_billing_unavailable");
  try {
    return input.platform === "ios"
      ? await (store as NonNullable<StoreBilling["apple"]>).verifyTransaction(input.token)
      : await (store as NonNullable<StoreBilling["google"]>).getSubscription(input.token);
  } catch (err) {
    if (err instanceof InvalidStorePurchase) throw badRequest("invalid_purchase");
    throw err;
  }
}

/** The sponsor's current subscription comes from a store (the app then offers "Manage"). */
export async function activeStoreOf(db: Db, sponsorId: string) {
  const [row] = await db
    .select({ store: subscriptions.store })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.sponsorId, sponsorId),
        eq(subscriptions.status, "active"),
        sql`${subscriptions.endsAt} > now()`,
        sql`${subscriptions.store} is not null`,
      ),
    )
    .orderBy(sql`${subscriptions.endsAt} desc`)
    .limit(1);
  return row?.store ?? null;
}
