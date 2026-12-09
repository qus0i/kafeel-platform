import {
  type CreateSalaryRequest,
  RECEIPT_KEY_PATTERN,
  type ReceiptContentType,
  SALARY_RETENTION_DAYS,
  type SalaryRecord,
} from "@kafeel/shared";

import { desc, eq, lt } from "drizzle-orm";
import type { Db } from "../../db/client";
import { salaryRecords } from "../../db/schema";
import {
  deleteFile,
  type FilesConfig,
  newReceiptKey,
  requireFiles,
  signRead,
  signUpload,
} from "../../lib/files";
import { badRequest, conflict } from "../../lib/http";
import { assertSponsorCanAccessWorker, findActiveLinkForWorker } from "../links/service";

/** A signed URL the sponsor's phone uploads the receipt image to, before creating the record. */
export async function createReceiptUpload(
  files: FilesConfig | null,
  sponsorId: string,
  contentType: ReceiptContentType,
) {
  const f = requireFiles(files);
  const key = newReceiptKey(sponsorId, contentType);
  const { url, expires } = await signUpload(f, key, contentType);
  return { key, uploadUrl: url, expiresAt: new Date(expires * 1000).toISOString() };
}

export async function createSalaryRecord(
  db: Db,
  files: FilesConfig | null,
  sponsorId: string,
  workerId: string,
  input: CreateSalaryRequest,
): Promise<SalaryRecord> {
  const link = await assertSponsorCanAccessWorker(db, sponsorId, workerId);
  // One day of slack for time zones ahead of UTC.
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  if (input.paidOn > tomorrow) throw badRequest("paid_on_in_future");

  const receiptKey = input.receiptKey ?? null;
  if (receiptKey) {
    // Only a key issued to this sponsor can be attached.
    if (!RECEIPT_KEY_PATTERN.test(receiptKey) || !receiptKey.startsWith(`receipts/${sponsorId}/`)) {
      throw badRequest("invalid_receipt");
    }
    requireFiles(files);
  }

  const [row] = await db
    .insert(salaryRecords)
    .values({
      linkId: link.id,
      month: input.month,
      paidOn: input.paidOn,
      amountMinor: input.amountMinor,
      currency: input.currency,
      receiptKey,
    })
    .onConflictDoNothing({ target: salaryRecords.receiptKey })
    .returning();
  if (!row) throw conflict("receipt_already_used");
  return toRecord(files, row);
}

async function listForLink(db: Db, files: FilesConfig | null, linkId: string) {
  const rows = await db
    .select()
    .from(salaryRecords)
    .where(eq(salaryRecords.linkId, linkId))
    .orderBy(desc(salaryRecords.month), desc(salaryRecords.createdAt));
  return Promise.all(rows.map((r) => toRecord(files, r)));
}

export async function listForSponsor(
  db: Db,
  files: FilesConfig | null,
  sponsorId: string,
  workerId: string,
) {
  const link = await assertSponsorCanAccessWorker(db, sponsorId, workerId);
  return listForLink(db, files, link.id);
}

/** The worker's own history with her current sponsor (annex A-4). */
export async function listForWorker(db: Db, files: FilesConfig | null, workerId: string) {
  const active = await findActiveLinkForWorker(db, workerId);
  return active ? listForLink(db, files, active.link.id) : [];
}

async function toRecord(
  files: FilesConfig | null,
  r: typeof salaryRecords.$inferSelect,
): Promise<SalaryRecord> {
  return {
    id: r.id,
    month: r.month,
    paidOn: r.paidOn,
    amountMinor: r.amountMinor,
    currency: r.currency,
    receiptUrl: r.receiptKey && files ? await signRead(files, r.receiptKey) : null,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Daily job: deletes records older than two years and their receipt images.
 * The image goes first; a record whose image could not be deleted stays for
 * the next run, so no image is left without a record pointing at it.
 */
export async function purgeOldSalaries(
  db: Db,
  files: FilesConfig | null,
  now = new Date(),
  fetchFn: typeof fetch = fetch,
) {
  const cutoff = new Date(now.getTime() - SALARY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const old = await db
    .select({ id: salaryRecords.id, receiptKey: salaryRecords.receiptKey })
    .from(salaryRecords)
    .where(lt(salaryRecords.createdAt, cutoff));
  let deleted = 0;
  for (const r of old) {
    if (r.receiptKey) {
      if (!files) continue;
      try {
        await deleteFile(files, r.receiptKey, fetchFn);
      } catch (err) {
        console.error("[salary.purge]", err);
        continue;
      }
    }
    await db.delete(salaryRecords).where(eq(salaryRecords.id, r.id));
    deleted++;
  }
  return deleted;
}
