import { INVITE_TTL_DAYS, type Invitation, type Link } from "@kafeel/shared";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/client";
import { invitations, sponsorWorkerLinks, users } from "../../db/schema";
import { emit } from "../../lib/events";
import { ApiError, conflict, notFound } from "../../lib/http";
import { generateInviteCode } from "./code";
import { runLinkEnded } from "./events";

/** A sponsor may keep this many pending invitations at once. */
export const MAX_PENDING_INVITATIONS = 5;

/**
 * The one check every module uses before a sponsor touches worker data
 * (annex A-8, acceptance test 10). Returns the active link or null.
 */
export async function findActiveLink(db: Db, sponsorId: string, workerId: string) {
  const [link] = await db
    .select()
    .from(sponsorWorkerLinks)
    .where(
      and(
        eq(sponsorWorkerLinks.sponsorId, sponsorId),
        eq(sponsorWorkerLinks.workerId, workerId),
        eq(sponsorWorkerLinks.status, "active"),
      ),
    );
  return link ?? null;
}

/** Throws 404 unless the sponsor has an active link to the worker. 404, not 403, so ids cannot be probed. */
export async function assertSponsorCanAccessWorker(db: Db, sponsorId: string, workerId: string) {
  const link = await findActiveLink(db, sponsorId, workerId);
  if (!link) throw notFound("worker_not_found");
  return link;
}

export async function createInvitation(db: Db, sponsorId: string): Promise<Invitation> {
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
  return db.transaction(async (tx) => {
    // Lock the sponsor row so concurrent requests cannot both pass the cap below,
    // and so an account deletion running now is seen once it commits.
    const [sponsor] = await tx
      .select({ deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, sponsorId))
      .for("update");
    if (!sponsor || sponsor.deletedAt) throw notFound("account_not_found");
    const [{ pending } = { pending: 0 }] = await tx
      .select({ pending: sql<number>`count(*)::int` })
      .from(invitations)
      .where(
        and(
          eq(invitations.sponsorId, sponsorId),
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date()),
        ),
      );
    if (pending >= MAX_PENDING_INVITATIONS) throw conflict("too_many_pending_invitations");

    // A collision on the unique code is astronomically unlikely; retry a few times anyway.
    for (let attempt = 0; attempt < 5; attempt++) {
      const rows = await tx
        .insert(invitations)
        .values({ sponsorId, code: generateInviteCode(), expiresAt })
        .onConflictDoNothing({ target: invitations.code })
        .returning();
      if (rows[0]) return toInvitation(rows[0]);
    }
    throw new Error("could not generate a unique invitation code");
  });
}

export async function listPendingInvitations(db: Db, sponsorId: string): Promise<Invitation[]> {
  const rows = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.sponsorId, sponsorId),
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(invitations.createdAt));
  return rows.map(toInvitation);
}

export async function revokeInvitation(db: Db, sponsorId: string, invitationId: string) {
  const rows = await db
    .update(invitations)
    .set({ status: "revoked" })
    .where(
      and(
        eq(invitations.id, invitationId),
        eq(invitations.sponsorId, sponsorId),
        eq(invitations.status, "pending"),
      ),
    )
    .returning({ id: invitations.id });
  if (!rows[0]) throw notFound("invitation_not_found");
}

/** A pending, unexpired invitation whose sponsor is not suspended or deleted, or null. */
export async function findUsableInvitation(db: Db, code: string) {
  const [row] = await db
    .select({ invitation: invitations, sponsorName: users.name })
    .from(invitations)
    .innerJoin(users, eq(users.id, invitations.sponsorId))
    .where(
      and(
        eq(invitations.code, code),
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, new Date()),
        sql`${users.suspendedAt} is null`,
        sql`${users.deletedAt} is null`,
      ),
    );
  return row ?? null;
}

/**
 * Accepts `code` for `workerId`: marks the invitation accepted and creates the
 * active link, atomically. Fails if the worker already has an active link.
 */
export async function acceptInvitation(db: Db, code: string, workerId: string): Promise<Link> {
  const link = await db.transaction(async (tx): Promise<Link> => {
    // Lock both accounts first (users before invitations, the same order as
    // account deletion), so a deletion of either side running now is either
    // finished and seen here, or waits and then ends the new link.
    const [target] = await tx
      .select({ sponsorId: invitations.sponsorId })
      .from(invitations)
      .where(eq(invitations.code, code));
    if (!target) throw new ApiError(410, "invitation_invalid_or_expired");
    const people = await tx
      .select({
        id: users.id,
        name: users.name,
        suspendedAt: users.suspendedAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(inArray(users.id, [target.sponsorId, workerId]))
      .orderBy(users.id)
      .for("share");
    const sponsor = people.find((p) => p.id === target.sponsorId);
    const worker = people.find((p) => p.id === workerId);
    if (!worker || worker.deletedAt) throw notFound("account_not_found");
    if (!sponsor || sponsor.suspendedAt || sponsor.deletedAt) {
      throw new ApiError(410, "invitation_invalid_or_expired");
    }

    const [invitation] = await tx
      .update(invitations)
      .set({ status: "accepted", acceptedBy: workerId, acceptedAt: new Date() })
      .where(
        and(
          eq(invitations.code, code),
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!invitation) throw new ApiError(410, "invitation_invalid_or_expired");

    const [existing] = await tx
      .select({ id: sponsorWorkerLinks.id })
      .from(sponsorWorkerLinks)
      .where(
        and(eq(sponsorWorkerLinks.workerId, workerId), eq(sponsorWorkerLinks.status, "active")),
      );
    if (existing) throw conflict("already_linked");

    const [link] = await tx
      .insert(sponsorWorkerLinks)
      .values({ sponsorId: sponsor.id, workerId, invitationId: invitation.id })
      .returning();
    if (!link) throw new Error("link insert returned nothing");
    return {
      id: link.id,
      other: { id: sponsor.id, name: sponsor.name },
      linkedAt: link.createdAt.toISOString(),
    };
  });
  void emit("linked", { linkId: link.id, sponsorId: link.other.id, workerId });
  return link;
}

/** Used by the sign-up hook. A lost race (code used meanwhile) leaves an unlinked worker who can enter a new code. */
export async function acceptInvitationForNewWorker(db: Db, code: string, workerId: string) {
  try {
    await acceptInvitation(db, code, workerId);
  } catch (err) {
    if (err instanceof ApiError) {
      console.warn(`[links] new worker ${workerId} could not accept invitation: ${err.code}`);
      return;
    }
    throw err;
  }
}

export async function listMyLinks(
  db: Db,
  userId: string,
  role: "sponsor" | "worker",
): Promise<Link[]> {
  const mine = role === "sponsor" ? sponsorWorkerLinks.sponsorId : sponsorWorkerLinks.workerId;
  const other = role === "sponsor" ? sponsorWorkerLinks.workerId : sponsorWorkerLinks.sponsorId;
  const rows = await db
    .select({
      id: sponsorWorkerLinks.id,
      linkedAt: sponsorWorkerLinks.createdAt,
      otherId: users.id,
      otherName: users.name,
    })
    .from(sponsorWorkerLinks)
    .innerJoin(users, eq(users.id, other))
    .where(and(eq(mine, userId), eq(sponsorWorkerLinks.status, "active")))
    .orderBy(desc(sponsorWorkerLinks.createdAt));
  return rows.map((r) => ({
    id: r.id,
    other: { id: r.otherId, name: r.otherName },
    linkedAt: r.linkedAt.toISOString(),
  }));
}

/**
 * Ends an active link; either side may do it. No app offers this any more
 * (decision 0005): test builds from before 2026-12-24 still call it, and in the
 * apps a link now ends only with one of the two accounts. Modules registered with
 * onLinkEnded delete the worker's data for this link in the same transaction
 * (contract 12.6).
 */
export async function endLink(db: Db, linkId: string, userId: string) {
  const ended = await db.transaction(async (tx) => {
    const [link] = await tx
      .update(sponsorWorkerLinks)
      .set({ status: "ended", endedAt: new Date(), endedBy: userId })
      .where(
        and(
          eq(sponsorWorkerLinks.id, linkId),
          eq(sponsorWorkerLinks.status, "active"),
          sql`(${sponsorWorkerLinks.sponsorId} = ${userId} or ${sponsorWorkerLinks.workerId} = ${userId})`,
        ),
      )
      .returning();
    if (!link) throw notFound("link_not_found");
    await runLinkEnded(tx, link);
    return link;
  });
  void emit("linkEnded", {
    linkId: ended.id,
    sponsorId: ended.sponsorId,
    workerId: ended.workerId,
    endedBy: userId,
  });
}

/**
 * The worker's active link with the sponsor's name, or null. With `lock` (inside
 * a transaction) the link row is locked, so endLink waits until the caller's
 * writes for this link are committed and then removes them with the link.
 */
export async function findActiveLinkForWorker(
  db: Db | Tx,
  workerId: string,
  opts: { lock?: boolean } = {},
) {
  const query = db
    .select({ link: sponsorWorkerLinks, sponsorName: users.name })
    .from(sponsorWorkerLinks)
    .innerJoin(users, eq(users.id, sponsorWorkerLinks.sponsorId))
    .where(and(eq(sponsorWorkerLinks.workerId, workerId), eq(sponsorWorkerLinks.status, "active")));
  const [row] = opts.lock ? await query.for("update", { of: sponsorWorkerLinks }) : await query;
  return row ?? null;
}

function toInvitation(row: typeof invitations.$inferSelect): Invitation {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}
