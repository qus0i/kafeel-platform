import { and, eq, like, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { sessions, twoFactors, users, verifications } from "../../db/schema";

/**
 * Last resort for an admin who lost both the phone with the authenticator app
 * and the backup codes (run on the server: src/cli/reset-admin-2fa.ts).
 * Removes the app and every remembered device, and ends every session. The
 * next sign-in with the password must set the app up again before any admin
 * endpoint answers.
 */
export async function resetAdminTwoFactor(db: Db, email: string): Promise<"reset" | "not_admin"> {
  return db.transaction(async (tx) => {
    const [admin] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(sql`lower(${users.email})`, email.toLowerCase()), eq(users.role, "admin")))
      .for("update");
    if (!admin) return "not_admin";
    await tx.delete(twoFactors).where(eq(twoFactors.userId, admin.id));
    await tx
      .delete(verifications)
      .where(
        and(eq(verifications.value, admin.id), like(verifications.identifier, "trust-device-%")),
      );
    await tx.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, admin.id));
    await tx.delete(sessions).where(eq(sessions.userId, admin.id));
    return "reset";
  });
}
