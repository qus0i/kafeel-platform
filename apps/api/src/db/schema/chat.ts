import { sql } from "drizzle-orm";
import { index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
    /** The sender's app language when they wrote it. */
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
