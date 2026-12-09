import { doublePrecision, index, pgTable, real, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { sponsorWorkerLinks } from "./links";

/**
 * Worker locations, about one every 4 hours. Deleted after 30 days and when the
 * link ends (contract 12.6); sponsors only ever see the latest point of their
 * own active link, and only while consent is granted.
 */
export const locationPoints = pgTable(
  "location_points",
  {
    id: uuid().primaryKey().defaultRandom(),
    workerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    linkId: uuid()
      .notNull()
      .references(() => sponsorWorkerLinks.id, { onDelete: "cascade" }),
    latitude: doublePrecision().notNull(),
    longitude: doublePrecision().notNull(),
    /** Metres, as reported by the phone. */
    accuracy: real(),
    /** When the phone took the reading. */
    recordedAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("location_points_link_recorded_idx").on(t.linkId, t.recordedAt),
    index("location_points_created_idx").on(t.createdAt),
  ],
);
