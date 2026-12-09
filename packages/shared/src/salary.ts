import { z } from "zod";
import { RECEIPT_CONTENT_TYPES } from "./receipts";

export const SALARY_CURRENCIES = ["JOD", "USD", "SAR", "AED", "KWD"] as const;

/** Receipts are kept two years (contract 12.6), then the record and image are deleted. */
export const SALARY_RETENTION_DAYS = 730;

export const salaryMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "YYYY-MM");

export const createSalaryRequestSchema = z.object({
  month: salaryMonthSchema,
  paidOn: z.iso.date(),
  amountMinor: z.number().int().positive().max(1_000_000_000),
  currency: z.enum(SALARY_CURRENCIES),
  /** From POST /v1/salary/receipts; the image must be uploaded before this call. */
  receiptKey: z.string().max(120).nullable().optional(),
});
export type CreateSalaryRequest = z.infer<typeof createSalaryRequestSchema>;

export const salaryRecordSchema = z.object({
  id: z.uuid(),
  month: salaryMonthSchema,
  paidOn: z.iso.date(),
  amountMinor: z.number().int(),
  currency: z.string(),
  /** Short-lived signed link to the receipt image, or null when there is none. */
  receiptUrl: z.url().nullable(),
  createdAt: z.iso.datetime(),
});
export type SalaryRecord = z.infer<typeof salaryRecordSchema>;

export const salaryListResponseSchema = z.object({ records: z.array(salaryRecordSchema) });
export const salaryRecordResponseSchema = z.object({ record: salaryRecordSchema });

export const receiptUploadRequestSchema = z.object({ contentType: z.enum(RECEIPT_CONTENT_TYPES) });
export const receiptUploadResponseSchema = z.object({
  key: z.string(),
  uploadUrl: z.url(),
  expiresAt: z.iso.datetime(),
});
