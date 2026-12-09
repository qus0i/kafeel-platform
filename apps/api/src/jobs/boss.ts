import { PgBoss } from "pg-boss";

/**
 * Scheduled and background jobs run on Postgres via pg-boss (no Redis).
 * Planned jobs: purge locations older than 30 days, expire subscriptions,
 * alert on missing location updates, purge receipts after two years.
 */
export async function startJobs(databaseUrl: string) {
  const boss = new PgBoss({ connectionString: databaseUrl });
  boss.on("error", (err) => console.error("[jobs]", err));
  await boss.start();
  return boss;
}
