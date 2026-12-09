import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { sponsorWorkerLinks } from "./links";

/**
 * Every location consent and withdrawal, with the time, the version of the
 * consent text and the language it was shown in (annex A-8, annex C, 12.4).
 * Append-only: rows are never updated or deleted, so this is the audit log.
 * When a worker account is deleted the rows stay, without the user reference.
 */
export const consents = pgTable(
  "consents",
  {
    id: uuid().primaryKey().defaultRandom(),
    workerId: uuid().references(() => users.id, { onDelete: "set null" }),
    /** The link (and so the sponsor) the consent was given for. */
    linkId: uuid().references(() => sponsorWorkerLinks.id, { onDelete: "set null" }),
    kind: text({ enum: ["location"] }).notNull(),
    action: text({ enum: ["granted", "withdrawn"] }).notNull(),
    textVersion: text().notNull(),
    locale: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("consents_link_kind_idx").on(t.linkId, t.kind, t.createdAt)],
);
