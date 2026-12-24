import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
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

/** Code types of Better Auth's email-otp plugin. */
const OTP_TYPES = ["email-verification", "forget-password", "sign-in", "change-email"];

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
    // Lock order: the user's active links first, then the user row. Chat,
    // location and consent writes lock their link and then, through foreign
    // keys, share-lock the user; taking the links first means we wait for them
    // instead of deadlocking with them.
    await tx
      .select({ id: sponsorWorkerLinks.id })
      .from(sponsorWorkerLinks)
      .where(
        and(
          eq(sponsorWorkerLinks.status, "active"),
          or(eq(sponsorWorkerLinks.sponsorId, userId), eq(sponsorWorkerLinks.workerId, userId)),
        ),
      )
      .orderBy(sponsorWorkerLinks.id)
      .for("update");
    const [user] = await tx
      .select({ id: users.id, name: users.name, email: users.email })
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
    // The email-otp plugin stores codes as "<type>-otp-<email>"; match those
    // exactly, so another address ending in the same text is untouched.
    const email = user.email.toLowerCase();
    await tx.delete(verifications).where(
      inArray(
        sql`lower(${verifications.identifier})`,
        OTP_TYPES.map((type) => `${type}-otp-${email}`),
      ),
    );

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
    return { links, name: user.name };
  });

  for (const link of ended.links) {
    void emit("linkEnded", {
      linkId: link.id,
      sponsorId: link.sponsorId,
      workerId: link.workerId,
      endedBy: userId,
      endedByName: ended.name,
    });
  }
}
