import { z } from "zod";
import { localeSchema } from "./locales";

/**
 * Version of the consent text in annex C. Bump it whenever the wording in
 * packages/i18n (consent.body) changes, so the log shows which text was agreed to.
 */
export const CONSENT_TEXT_VERSION = "2026-12-24.2";

/** The contract's interval (12.5). The server stores at most one point per MIN_POINT_GAP. */
export const LOCATION_INTERVAL_MINUTES = 240;
export const MIN_POINT_GAP_MINUTES = 200;

export const consentStateSchema = z.enum(["granted", "withdrawn", "none"]);
export type ConsentState = z.infer<typeof consentStateSchema>;

export const consentRequestSchema = z.object({
  /** The link the form was shown for; refused if the active link has changed since. */
  linkId: z.uuid(),
  granted: z.boolean(),
  textVersion: z.string().min(1).max(40),
  /** The language the consent text was shown in. */
  locale: localeSchema,
});
export type ConsentRequest = z.infer<typeof consentRequestSchema>;

export const consentResponseSchema = z.object({
  state: consentStateSchema,
  /** The active link the state is for, or null when there is none. */
  linkId: z.uuid().nullable(),
  /** Present when there is an active link: the sponsor the consent is for. */
  sponsorName: z.string().nullable(),
  updatedAt: z.iso.datetime().nullable(),
});
export type ConsentResponse = z.infer<typeof consentResponseSchema>;

export const locationReportSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000).nullable().optional(),
  recordedAt: z.iso.datetime(),
});
export type LocationReport = z.infer<typeof locationReportSchema>;

export const locationReportResponseSchema = z.object({
  /** false when a point was stored less than MIN_POINT_GAP ago; the phone just waits. */
  stored: z.boolean(),
});

export const latestLocationSchema = z.object({
  consent: consentStateSchema,
  location: z
    .object({
      latitude: z.number(),
      longitude: z.number(),
      accuracy: z.number().nullable(),
      recordedAt: z.iso.datetime(),
    })
    .nullable(),
});
export type LatestLocation = z.infer<typeof latestLocationSchema>;
