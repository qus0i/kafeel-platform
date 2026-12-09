import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sponsorWorkerLinks } from "./links";

/**
 * Screen-share sessions: who asked, when it started and ended. Only this
 * metadata is kept; the stream itself is never recorded (contract 12.5). Rows
 * belong to the link and are deleted when it ends. Admins never read this table.
 */
export const screenSessions = pgTable(
  "screen_sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    linkId: uuid()
      .notNull()
      .references(() => sponsorWorkerLinks.id, { onDelete: "cascade" }),
    status: text({ enum: ["requested", "active", "ended", "declined"] })
      .notNull()
      .default("requested"),
    requestedAt: timestamp({ withTimezone: true }).notNull().default(sql`clock_timestamp()`),
    startedAt: timestamp({ withTimezone: true }),
    endedAt: timestamp({ withTimezone: true }),
    /** The user who ended or declined it. */
    endedBy: uuid(),
  },
  (t) => [index("screen_sessions_link_idx").on(t.linkId, t.requestedAt)],
);
