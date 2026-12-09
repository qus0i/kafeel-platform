import { PgBoss } from "pg-boss";
import type { Db } from "../db/client";
import type { FilesConfig } from "../lib/files";
import type { ScreenRelay } from "../lib/livekit";
import { purgeOldLocations } from "../modules/location/service";
import { purgeOldSalaries, purgeUnattachedReceipts } from "../modules/salary/service";
import { endUnpaidSessions } from "../modules/screen/service";

/**
 * Scheduled and background jobs run on Postgres via pg-boss (no Redis).
 * Still to come: alert on missing location updates.
 */
export async function startJobs(
  databaseUrl: string,
  db: Db,
  files: FilesConfig | null,
  screen: ScreenRelay | null,
) {
  const boss = new PgBoss({ connectionString: databaseUrl });
  boss.on("error", (err) => console.error("[jobs]", err));
  await boss.start();

  await boss.createQueue("location.purge");
  await boss.schedule("location.purge", "15 3 * * *", null, { tz: "Asia/Amman" });
  await boss.work("location.purge", async () => {
    const n = await purgeOldLocations(db);
    console.log(`[jobs] location.purge deleted ${n} points`);
  });

  await boss.createQueue("salary.purge");
  await boss.schedule("salary.purge", "30 3 * * *", null, { tz: "Asia/Amman" });
  await boss.work("salary.purge", async () => {
    const n = await purgeOldSalaries(db, files);
    const orphans = await purgeUnattachedReceipts(db, files);
    console.log(`[jobs] salary.purge deleted ${n} records, ${orphans} unattached receipts`);
  });

  // Paid time can run out while a sponsor is watching: close those rooms.
  await boss.createQueue("screen.unpaid");
  await boss.schedule("screen.unpaid", "* * * * *");
  await boss.work("screen.unpaid", async () => {
    const n = await endUnpaidSessions(db, screen);
    if (n) console.log(`[jobs] screen.unpaid ended ${n} sessions`);
  });

  return boss;
}
