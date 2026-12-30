import { z } from "zod";

/** Text only (annex A-6): no voice or images. */
export const CHAT_MAX_LENGTH = 2000;
export const CHAT_PAGE_SIZE = 50;

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});
export type SendMessage = z.infer<typeof sendMessageSchema>;

export const chatMessageSchema = z.object({
  id: z.uuid(),
  linkId: z.uuid(),
  senderId: z.uuid(),
  /** The text as written, in `sourceLang` (the sender's app language unless the letters differ). */
  body: z.string(),
  sourceLang: z.string(),
  /**
   * The text in the reader's language, the only one the other side sees; null
   * when the languages match or translation failed.
   */
  translated: z.string().nullable(),
  /** Who translated it: Google's terms ask for its name next to its translations. */
  translatedBy: z.enum(["azure", "google"]).nullable().default(null),
  createdAt: z.iso.datetime(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatPageSchema = z.object({
  messages: z.array(chatMessageSchema),
  /** Pass as `before` to load older messages; null at the start of the conversation. */
  nextBefore: z.string().nullable(),
  /**
   * The reader's language: the one saved on the account, which messages are
   * translated to. A phone can show the app in another one (a new sign-in).
   */
  lang: z.string().optional(),
  /** There is a voice for the reader's language, so messages can be listened to. */
  listen: z.boolean().default(false),
});
export type ChatPage = z.infer<typeof chatPageSchema>;
export const chatMessageResponseSchema = z.object({ message: chatMessageSchema });

/** A message read aloud in the reader's language: a short recording, base64. */
export const chatSpeechSchema = z.object({
  audio: z.string().min(1),
  mime: z.string().startsWith("audio/"),
});
export type ChatSpeech = z.infer<typeof chatSpeechSchema>;

/**
 * Reporting a message (App Store 1.2, Google Play UGC policy): either side can
 * report a message the other side sent. The admin sees the reported text only.
 */
export const reportMessageSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type ReportMessage = z.infer<typeof reportMessageSchema>;

const reportPartySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(["sponsor", "worker"]),
  suspended: z.boolean(),
});

export const chatReportSchema = z.object({
  id: z.uuid(),
  /** The reported text as it was when reported; kept after the chat is deleted. */
  body: z.string(),
  reason: z.string().nullable(),
  /** The message is still in the chat (not removed by an admin, link not ended). */
  inChat: z.boolean(),
  status: z.enum(["open", "resolved"]),
  createdAt: z.iso.datetime(),
  reporter: reportPartySchema,
  reported: reportPartySchema,
});
export type ChatReport = z.infer<typeof chatReportSchema>;

export const chatReportListSchema = z.object({ reports: z.array(chatReportSchema) });
