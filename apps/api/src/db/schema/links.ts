import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "./_columns";
import { users } from "./auth";

/** A sponsor's invitation for a worker to join and link to them. */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid().primaryKey().defaultRandom(),
    sponsorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Short code the worker types or opens as a link. Unambiguous alphabet, see links/code.ts. */
    code: text().notNull().unique(),
    status: text({ enum: ["pending", "accepted", "revoked"] })
      .notNull()
      .default("pending"),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    acceptedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("invitations_sponsor_id_idx").on(t.sponsorId)],
);

/**
 * The link between a sponsor and a worker. Every sponsor query for worker data
 * goes through an active row here (contract annex A-8, acceptance test 10).
 * A worker has at most one active link; a sponsor may have several workers.
 */
export const sponsorWorkerLinks = pgTable(
  "sponsor_worker_links",
  {
    id: uuid().primaryKey().defaultRandom(),
    sponsorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    invitationId: uuid().references(() => invitations.id, { onDelete: "set null" }),
    status: text({ enum: ["active", "ended"] })
      .notNull()
      .default("active"),
    endedAt: timestamp({ withTimezone: true }),
    endedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("links_one_active_per_worker").on(t.workerId).where(sql`${t.status} = 'active'`),
    index("links_sponsor_id_idx").on(t.sponsorId),
  ],
);
