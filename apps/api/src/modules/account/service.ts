import { and, eq, isNull, like, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import {
  accounts,
  invitations,
  pushTokens,
  sessions,
  sponsorWorkerLinks,
  users,
  verifications,
} from "../../db/schema";
import { emit } from "../../lib/events";
import { notFound } from "../../lib/http";
import { runLinkEnded } from "../links/events";

/**
 * Deletes a sponsor's or worker's account (App Store 5.1.1(v), Google Play
 * account-deletion policy, contract 12.6), in one transaction:
 *
 * - every active link ends, so the onLinkEnded handlers delete the worker's
 *   locations, chat and screen sessions for it, as when a link is ended by hand;
 * - pending invitations are revoked;
 * - sessions (and with them push tokens), sign-in methods and codes are deleted;
 * - name, email and username are replaced, so nothing identifies the person and
 *   the email can sign up again.
 *
 * The users row itself stays, marked `deletedAt`: salary records hang off the
 * link and are kept two years (12.6), and the consent log is append-only.
 * Payments stay for the accounts. Admin accounts are never deleted this way.
 */
export async function deleteAccount(db: Db, userId: string) {
  const ended = await db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .for("update");
    if (!user) throw notFound("account_not_found");

    const links = await tx
      .update(sponsorWorkerLinks)
      .set({ status: "ended", endedAt: new Date(), endedBy: userId })
      .where(
        and(
          eq(sponsorWorkerLinks.status, "active"),
          or(eq(sponsorWorkerLinks.sponsorId, userId), eq(sponsorWorkerLinks.workerId, userId)),
        ),
      )
      .returning();
    for (const link of links) await runLinkEnded(tx, link);

    await tx
      .update(invitations)
      .set({ status: "revoked" })
      .where(and(eq(invitations.sponsorId, userId), eq(invitations.status, "pending")));

    await tx.delete(pushTokens).where(eq(pushTokens.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(accounts).where(eq(accounts.userId, userId));
    // Better Auth keys codes by email ("<type>-otp-<email>"); escape LIKE wildcards.
    const email = user.email.toLowerCase().replace(/[\\%_]/g, (m) => `\\${m}`);
    await tx
      .delete(verifications)
      .where(like(sql`lower(${verifications.identifier})`, `%${email}`));

    await tx
      .update(users)
      .set({
        name: "",
        email: `deleted-${userId}@deleted.invalid`,
        emailVerified: false,
        username: null,
        displayUsername: null,
        image: null,
        deletedAt: new Date(),
      })
      .where(eq(users.id, userId));
    return links;
  });

  for (const link of ended) {
    void emit("linkEnded", {
      linkId: link.id,
      sponsorId: link.sponsorId,
      workerId: link.workerId,
      endedBy: userId,
    });
  }
}
