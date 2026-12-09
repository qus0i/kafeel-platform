import { z } from "zod";

/**
 * Live screen sharing (annex A-6, contract 12.4 b / 12.5): the sponsor asks,
 * the worker accepts each session, either side ends it, nothing is recorded.
 */
export const SCREEN_REQUEST_TTL_SECONDS = 60;

export const screenSessionStatusSchema = z.enum([
  "requested",
  "active",
  "ended",
  "declined",
  "expired",
]);
export type ScreenSessionStatus = z.infer<typeof screenSessionStatusSchema>;

export const screenSessionSchema = z.object({
  id: z.uuid(),
  sponsorId: z.uuid(),
  workerId: z.uuid(),
  /** The other side's display name, for the request and the viewer header. */
  sponsorName: z.string(),
  workerName: z.string(),
  status: screenSessionStatusSchema,
  requestedAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
});
export type ScreenSession = z.infer<typeof screenSessionSchema>;

export const screenSessionResponseSchema = z.object({ session: screenSessionSchema });
export const maybeScreenSessionResponseSchema = z.object({
  session: screenSessionSchema.nullable(),
});

/** What a phone needs to join the LiveKit room: the worker may only publish her screen, the sponsor may only watch. */
export const screenJoinResponseSchema = z.object({
  session: screenSessionSchema,
  url: z.string(),
  token: z.string(),
});
export type ScreenJoin = z.infer<typeof screenJoinResponseSchema>;
