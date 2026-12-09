import { PgBoss } from "pg-boss";
import type { Db } from "../db/client";
import { purgeOldLocations } from "../modules/location/service";

/**
 * Scheduled and background jobs run on Postgres via pg-boss (no Redis).
 * Still to come: expire subscriptions, alert on missing location updates,
 * purge receipts after two years.
 */
export async function startJobs(databaseUrl: string, db: Db) {
  const boss = new PgBoss({ connectionString: databaseUrl });
  boss.on("error", (err) => console.error("[jobs]", err));
  await boss.start();

  await boss.createQueue("location.purge");
  await boss.schedule("location.purge", "15 3 * * *", null, { tz: "Asia/Amman" });
  await boss.work("location.purge", async () => {
    const n = await purgeOldLocations(db);
    console.log(`[jobs] location.purge deleted ${n} points`);
  });

  return boss;
}
