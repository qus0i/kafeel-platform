import { APPS, RELEASE_PLATFORMS } from "@kafeel/shared";
import { integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Installable builds published on this server, one row per app, platform and
 * native version. The highest version is the one phones must have. Over-the-air
 * updates are not here: EAS Update serves those.
 */
export const appReleases = pgTable(
  "app_releases",
  {
    app: text({ enum: APPS }).notNull(),
    platform: text({ enum: RELEASE_PLATFORMS }).notNull(),
    nativeVersion: integer().notNull(),
    url: text().notNull(),
    publishedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.app, t.platform, t.nativeVersion] })],
);
