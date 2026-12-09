import { z } from "zod";

/** Invitation codes: 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L). */
export const INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const INVITE_CODE_LENGTH = 8;
export const INVITE_TTL_DAYS = 7;

export const inviteCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${INVITE_CODE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`), "invalid_code");

export const invitationSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  status: z.enum(["pending", "accepted", "revoked"]),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export type Invitation = z.infer<typeof invitationSchema>;

/** What a worker sees before signing up with a code. */
export const invitationPreviewSchema = z.object({
  sponsorName: z.string(),
  expiresAt: z.iso.datetime(),
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export const acceptInvitationRequestSchema = z.object({ code: inviteCodeSchema });

export const linkPersonSchema = z.object({ id: z.uuid(), name: z.string() });

/** One active link as seen by either side: `other` is the worker for a sponsor, the sponsor for a worker. */
export const linkSchema = z.object({
  id: z.uuid(),
  other: linkPersonSchema,
  linkedAt: z.iso.datetime(),
});
export type Link = z.infer<typeof linkSchema>;

export const myLinksResponseSchema = z.object({ links: z.array(linkSchema) });
export type MyLinksResponse = z.infer<typeof myLinksResponseSchema>;

export const invitationResponseSchema = z.object({ invitation: invitationSchema });
export const invitationListResponseSchema = z.object({ invitations: z.array(invitationSchema) });
export const linkResponseSchema = z.object({ link: linkSchema });

/** What a sponsor sees about a linked worker. Stage 3 modules add location and salary next to it. */
export const linkedWorkerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  locale: z.string(),
  linkedAt: z.iso.datetime(),
});
export const linkedWorkerResponseSchema = z.object({ worker: linkedWorkerSchema });
export type LinkedWorker = z.infer<typeof linkedWorkerSchema>;
