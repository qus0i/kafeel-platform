import { sql } from "drizzle-orm";
import {
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { sponsorWorkerLinks } from "./links";

/**
 * Chat between the two sides of a link (annex A-6). Messages belong to the link
 * and are deleted when it ends (contract 12.6). Admins never read this table.
 */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    linkId: uuid()
      .notNull()
      .references(() => sponsorWorkerLinks.id, { onDelete: "cascade" }),
    senderId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text().notNull(),
    /** The language it is written in: the sender's app language unless the letters differ. */
    sourceLang: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [index("chat_messages_link_created_idx").on(t.linkId, t.createdAt)],
);

/** Machine translations, one per message and target language, so each text is translated once. */
export const chatTranslations = pgTable(
  "chat_translations",
  {
    messageId: uuid()
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    lang: text().notNull(),
    text: text().notNull(),
    provider: text({ enum: ["azure", "google"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.lang] })],
);

/**
 * Messages a user reported (App Store 1.2, Google Play UGC). The text is copied
 * so the report survives the chat being deleted when the link ends. This is the
 * one place an admin sees chat text: only what a user chose to report.
 */
export const chatReports = pgTable(
  "chat_reports",
  {
    id: uuid().primaryKey().defaultRandom(),
    messageId: uuid().references(() => chatMessages.id, { onDelete: "set null" }),
    reporterId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reportedId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text().notNull(),
    reason: text(),
    status: text({ enum: ["open", "resolved"] })
      .notNull()
      .default("open"),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("chat_reports_status_created_idx").on(t.status, t.createdAt),
    uniqueIndex("chat_reports_message_reporter_uq").on(t.messageId, t.reporterId),
  ],
);
