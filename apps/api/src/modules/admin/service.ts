import {
  ADMIN_PAGE_SIZE,
  type AdminSponsor,
  type AdminSponsorDetail,
  type AdminSponsorList,
  type AdminStats,
  type Plan,
  type SubscriptionStatus,
} from "@kafeel/shared";
import { and, count, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import {
  payments,
  plans,
  sessions,
  sponsorWorkerLinks,
  subscriptions,
  users,
} from "../../db/schema";
import { ApiError, notFound } from "../../lib/http";

/*
 * The admin module reads accounts, links (counts only), subscriptions and
 * payments. It never reads locations, messages or screen sessions (annex A-5).
 */

/** Latest end date of each sponsor's non-cancelled subscriptions. */
function latestSubscription(db: Db) {
  return db
    .select({
      sponsorId: subscriptions.sponsorId,
      endsAt: sql<Date>`max(${subscriptions.endsAt})`.as("ends_at"),
    })
    .from(subscriptions)
    .where(eq(subscriptions.status, "active"))
    .groupBy(subscriptions.sponsorId)
    .as("latest_sub");
}

function activeWorkerCounts(db: Db) {
  return db
    .select({
      sponsorId: sponsorWorkerLinks.sponsorId,
      workerCount: sql<number>`count(*)::int`.as("worker_count"),
    })
    .from(sponsorWorkerLinks)
    .where(eq(sponsorWorkerLinks.status, "active"))
    .groupBy(sponsorWorkerLinks.sponsorId)
    .as("worker_counts");
}

const statusSql = (endsAt: unknown) =>
  sql<SubscriptionStatus>`case when ${endsAt} is null then 'none' when ${endsAt} > now() then 'active' else 'expired' end`;

export async function getStats(db: Db): Promise<AdminStats> {
  const sub = latestSubscription(db);
  const [sponsorsRow] = await db
    .select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${sub.endsAt} > now())::int`,
      expired: sql<number>`count(*) filter (where ${sub.endsAt} <= now())::int`,
      none: sql<number>`count(*) filter (where ${sub.endsAt} is null)::int`,
      suspended: sql<number>`count(*) filter (where ${users.suspendedAt} is not null)::int`,
    })
    .from(users)
    .leftJoin(sub, eq(sub.sponsorId, users.id))
    .where(and(eq(users.role, "sponsor"), isNull(users.deletedAt)));

  const [workersRow] = await db
    .select({
      total: sql<number>`count(*)::int`,
      linked: sql<number>`count(${sponsorWorkerLinks.id})::int`,
    })
    .from(users)
    .leftJoin(
      sponsorWorkerLinks,
      and(eq(sponsorWorkerLinks.workerId, users.id), eq(sponsorWorkerLinks.status, "active")),
    )
    .where(and(eq(users.role, "worker"), isNull(users.deletedAt)));

  return {
    sponsors: sponsorsRow ?? { total: 0, active: 0, expired: 0, none: 0, suspended: 0 },
    workers: workersRow ?? { total: 0, linked: 0 },
  };
}

function sponsorSelection(db: Db) {
  const sub = latestSubscription(db);
  const wc = activeWorkerCounts(db);
  const status = statusSql(sub.endsAt);
  const query = db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      createdAt: users.createdAt,
      suspendedAt: users.suspendedAt,
      endsAt: sub.endsAt,
      status,
      workerCount: sql<number>`coalesce(${wc.workerCount}, 0)::int`,
    })
    .from(users)
    .leftJoin(sub, eq(sub.sponsorId, users.id))
    .leftJoin(wc, eq(wc.sponsorId, users.id));
  return { query, status };
}

type SponsorRow = {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  suspendedAt: Date | null;
  endsAt: Date | string | null;
  status: SubscriptionStatus;
  workerCount: number;
};

function toAdminSponsor(r: SponsorRow): AdminSponsor {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    createdAt: r.createdAt.toISOString(),
    suspended: r.suspendedAt !== null,
    subscription: {
      status: r.status,
      // max() comes back from pg as a string, not a Date.
      endsAt: r.endsAt === null ? null : new Date(r.endsAt).toISOString(),
    },
    workerCount: r.workerCount,
  };
}

export async function listSponsors(
  db: Db,
  { q, status, page }: { q?: string; status?: SubscriptionStatus; page: number },
): Promise<AdminSponsorList> {
  const { query, status: statusExpr } = sponsorSelection(db);
  const pattern = q ? `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : undefined;
  const where = and(
    and(eq(users.role, "sponsor"), isNull(users.deletedAt)),
    pattern ? or(ilike(users.name, pattern), ilike(users.email, pattern)) : undefined,
    status ? sql`${statusExpr} = ${status}` : undefined,
  );

  const rows = await query
    .where(where)
    .orderBy(desc(users.createdAt))
    .limit(ADMIN_PAGE_SIZE)
    .offset((page - 1) * ADMIN_PAGE_SIZE);

  const sub = latestSubscription(db);
  const [totalRow] = await db
    .select({ total: count() })
    .from(users)
    .leftJoin(sub, eq(sub.sponsorId, users.id))
    .where(
      and(
        and(eq(users.role, "sponsor"), isNull(users.deletedAt)),
        pattern ? or(ilike(users.name, pattern), ilike(users.email, pattern)) : undefined,
        status ? sql`${statusSql(sub.endsAt)} = ${status}` : undefined,
      ),
    );

  return {
    items: rows.map(toAdminSponsor),
    page,
    pageSize: ADMIN_PAGE_SIZE,
    total: totalRow?.total ?? 0,
  };
}

export async function getSponsor(db: Db, id: string): Promise<AdminSponsorDetail> {
  const { query } = sponsorSelection(db);
  const [row] = await query.where(
    and(eq(users.id, id), and(eq(users.role, "sponsor"), isNull(users.deletedAt))),
  );
  if (!row) throw notFound("sponsor_not_found");

  // Names of linked workers only: no worker data beyond what the admin needs to support the account.
  const workers = await db
    .select({ id: users.id, name: users.name, linkedAt: sponsorWorkerLinks.createdAt })
    .from(sponsorWorkerLinks)
    .innerJoin(users, eq(users.id, sponsorWorkerLinks.workerId))
    .where(and(eq(sponsorWorkerLinks.sponsorId, id), eq(sponsorWorkerLinks.status, "active")));

  const paymentRows = await db
    .select()
    .from(payments)
    .where(eq(payments.sponsorId, id))
    .orderBy(desc(payments.createdAt))
    .limit(100);

  return {
    ...toAdminSponsor(row),
    workers: workers.map((w) => ({ ...w, linkedAt: w.linkedAt.toISOString() })),
    payments: paymentRows.map((p) => ({
      id: p.id,
      amountMinor: p.amountMinor,
      currency: p.currency,
      status: p.status,
      paidAt: p.paidAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
    })),
  };
}

/**
 * Suspends or re-activates a sponsor or worker account. Suspending also signs
 * the user out everywhere. Admin accounts cannot be suspended from the app.
 */
export async function setSuspended(db: Db, userId: string, suspended: boolean) {
  await db.transaction(async (tx) => {
    const [target] = await tx.select({ role: users.role }).from(users).where(eq(users.id, userId));
    if (!target) throw notFound("user_not_found");
    if (target.role === "admin") throw new ApiError(403, "cannot_suspend_admin");

    await tx
      .update(users)
      .set({ suspendedAt: suspended ? new Date() : null })
      .where(
        and(
          eq(users.id, userId),
          suspended ? isNull(users.suspendedAt) : isNotNull(users.suspendedAt),
        ),
      );
    if (suspended) await tx.delete(sessions).where(eq(sessions.userId, userId));
  });
}

export async function getPlan(db: Db): Promise<Plan | null> {
  const [row] = await db.select().from(plans).where(eq(plans.active, true)).limit(1);
  return row
    ? { priceMinor: row.priceMinor, currency: row.currency, durationDays: row.durationDays }
    : null;
}

/**
 * Sets the price and duration for new subscriptions. Existing subscriptions keep
 * what they paid for: the old plan row is kept (inactive) for their reference.
 */
export async function setPlan(db: Db, plan: Plan): Promise<Plan> {
  await db.transaction(async (tx) => {
    // Serialize concurrent edits so exactly one plan stays active (also enforced by plans_one_active).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('plans.active'))`);
    await tx.update(plans).set({ active: false }).where(eq(plans.active, true));
    await tx.insert(plans).values({ ...plan, active: true });
  });
  return plan;
}
