import { eq } from "drizzle-orm";
import { createDb } from "../db/client";
import { payments, plans, sessions, subscriptions, users } from "../db/schema";
import { loadEnv } from "../env";
import { createAuth } from "../modules/auth/auth";
import { createInvitation } from "../modules/links/service";

/**
 * Fills a local database with made-up accounts so the apps have something to
 * show: `pnpm --filter @kafeel/api db:seed`. Refuses to run outside development.
 * Every account's password is `password123`; the admin is admin@example.com.
 */
const env = loadEnv();
if (env.NODE_ENV !== "development") {
  console.error("db:seed only runs with NODE_ENV=development");
  process.exit(1);
}

const { db, pool } = createDb(env.DATABASE_URL);
const auth = createAuth(db, env, async () => {});
const DAY = 24 * 60 * 60 * 1000;
const password = "password123";

async function account(name: string, email: string, inviteCode?: string) {
  const [existing] = await db.select().from(users).where(eq(users.email, email));
  if (existing) return existing.id;
  const body = inviteCode ? { name, email, password, inviteCode } : { name, email, password };
  const { user } = await auth.api.signUpEmail({ body });
  return user.id;
}

try {
  const adminId = await account("Admin", "admin@example.com");
  await db.update(users).set({ role: "admin" }).where(eq(users.id, adminId));

  const [plan] = await db.select().from(plans).where(eq(plans.active, true));
  if (!plan) await db.insert(plans).values({ priceMinor: 5000, currency: "JOD", durationDays: 30 });

  const sponsors = [
    {
      name: "Sponsor Active",
      email: "active@example.com",
      endsInDays: 20,
      workers: ["Worker One", "Worker Two"],
    },
    {
      name: "Sponsor Expired",
      email: "expired@example.com",
      endsInDays: -5,
      workers: ["Worker Three"],
    },
    { name: "Sponsor New", email: "new@example.com", endsInDays: null, workers: [] },
  ];

  for (const s of sponsors) {
    const sponsorId = await account(s.name, s.email);
    const [hasSub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.sponsorId, sponsorId));
    if (s.endsInDays !== null && !hasSub) {
      const endsAt = new Date(Date.now() + s.endsInDays * DAY);
      const [sub] = await db
        .insert(subscriptions)
        .values({ sponsorId, startsAt: new Date(endsAt.getTime() - 30 * DAY), endsAt })
        .returning();
      await db.insert(payments).values({
        sponsorId,
        subscriptionId: sub?.id,
        amountMinor: 5000,
        currency: "JOD",
        status: "succeeded",
        gateway: "seed",
        paidAt: new Date(endsAt.getTime() - 30 * DAY),
      });
    }
    for (const [i, w] of s.workers.entries()) {
      const email = `${s.email.split("@")[0]}.worker${i + 1}@example.com`;
      const [exists] = await db.select().from(users).where(eq(users.email, email));
      if (exists) continue;
      const invitation = await createInvitation(db, sponsorId);
      await account(w, email, invitation.code);
    }
  }
  // Sign-up opens sessions; the seed should not leave any behind.
  await db.delete(sessions);
  console.log("Seeded. Admin: admin@example.com / password123");
} finally {
  await pool.end();
}
