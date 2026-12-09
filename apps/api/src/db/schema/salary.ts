import { date, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
