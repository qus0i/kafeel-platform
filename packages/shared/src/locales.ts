import { z } from "zod";

/**
 * The app's nine languages (contract annex A-2): Arabic, English and the
 * client's seven. Codes are ISO 639-1 where one exists; Twi uses "ak" (Akan),
 * the code translation services use for it. One slot is still free.
 */
export const SUPPORTED_LOCALES = ["ar", "en", "am", "om", "ti", "lg", "rn", "ak"] as const;

export const localeSchema = z.enum(SUPPORTED_LOCALES);
export type SupportedLocale = z.infer<typeof localeSchema>;

/** Unknown or missing → Arabic, the reference language. */
export function normalizeLocale(value: unknown): SupportedLocale {
  const base = typeof value === "string" ? value.split("-")[0]?.toLowerCase() : undefined;
  const parsed = localeSchema.safeParse(base);
  return parsed.success ? parsed.data : "ar";
}
