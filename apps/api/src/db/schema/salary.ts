import { date, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { sponsorWorkerLinks } from "./links";

/**
 * Salary payments a sponsor records for a worker (annex A-3): amount, month,
 * date paid and an optional receipt image in R2. The platform never moves money.
 * Kept two years after creation (12.6), also after the link ends, then deleted
 * with the image by the salary.purge job.
 */
export const salaryRecords = pgTable(
  "salary_records",
  {
    id: uuid().primaryKey().defaultRandom(),
    linkId: uuid()
      .notNull()
      .references(() => sponsorWorkerLinks.id, { onDelete: "cascade" }),
    month: text().notNull(),
    paidOn: date({ mode: "string" }).notNull(),
    amountMinor: integer().notNull(),
    currency: text().notNull(),
    receiptKey: text().unique(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("salary_link_month_idx").on(t.linkId, t.month),
    index("salary_created_idx").on(t.createdAt),
  ],
);

/**
 * Receipt uploads handed out but not yet attached to a salary record. Attaching
 * removes the row; the daily purge deletes images still here after a day, so a
 * failed or abandoned form never leaves an image in R2 for good.
 */
export const receiptUploads = pgTable(
  "receipt_uploads",
  {
    key: text().primaryKey(),
    sponsorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("receipt_uploads_created_idx").on(t.createdAt)],
);
