import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sessions, users } from "./auth";

/**
 * Expo push tokens, one row per device. A token moves to whoever signs in on
 * that device last; Expo's "DeviceNotRegistered" answer deletes it. Each row
 * belongs to the session that registered it, so signing out (or any session
 * revocation) removes it on the server even if the phone's own DELETE failed.
 */
export const pushTokens = pgTable(
  "push_tokens",
  {
    token: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    platform: text({ enum: ["ios", "android"] }).notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_tokens_user_idx").on(t.userId)],
);
