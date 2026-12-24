import type { AppRelease } from "@kafeel/shared";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { appReleases } from "../../db/schema";
import { notFound } from "../../lib/http";
import { broadcastPush, type PushOptions } from "../notify/service";

type Target = Pick<AppRelease, "app" | "platform">;

const forTarget = ({ app, platform }: Target) =>
  and(eq(appReleases.app, app), eq(appReleases.platform, platform));

export async function latestRelease(db: Db, target: Target): Promise<AppRelease | null> {
  const [row] = await db
    .select({
      app: appReleases.app,
      platform: appReleases.platform,
      nativeVersion: appReleases.nativeVersion,
      url: appReleases.url,
    })
    .from(appReleases)
    .where(forTarget(target))
    .orderBy(desc(appReleases.nativeVersion))
    .limit(1);
  return row ?? null;
}

/** Publishing the same version again replaces its link. */
export async function publishRelease(db: Db, release: AppRelease) {
  await db
    .insert(appReleases)
    .values(release)
    .onConflictDoUpdate({
      target: [appReleases.app, appReleases.platform, appReleases.nativeVersion],
      set: { url: release.url, publishedAt: new Date() },
    });
}

/** Takes a bad build back: phones stop being asked for it and the one before counts again. */
export async function withdrawRelease(db: Db, release: Omit<AppRelease, "url">) {
  const gone = await db
    .delete(appReleases)
    .where(and(forTarget(release), eq(appReleases.nativeVersion, release.nativeVersion)))
    .returning({ nativeVersion: appReleases.nativeVersion });
  if (gone.length === 0) throw notFound("release_not_found");
}

/** "There is an update" to every signed-in device of the app. Tapping it opens the update page. */
export function announceUpdate(
  db: Db,
  to: { app: AppRelease["app"]; platform?: AppRelease["platform"] },
  push: PushOptions,
) {
  return broadcastPush(
    db,
    { role: to.app, platform: to.platform },
    (m) => ({
      title: m.notify.updateTitle,
      body: m.notify.updateBody,
      data: { type: "update" },
    }),
    push,
  );
}
