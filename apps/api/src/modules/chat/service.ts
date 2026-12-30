import {
  CHAT_PAGE_SIZE,
  type ChatMessage,
  type ChatPage,
  type ChatReport,
  type ChatSpeech,
  normalizeLocale,
} from "@kafeel/shared";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import {
  chatMessages,
  chatReports,
  chatTranslations,
  sponsorWorkerLinks,
  users,
} from "../../db/schema";
import { emit } from "../../lib/events";
import { ApiError, badRequest, notFound } from "../../lib/http";
import type { Speaker } from "../../lib/speaker";
import type { TranslationProvider, Translator } from "../../lib/translator";
import { onLinkEnded } from "../links/events";
import { assertSponsorCanAccessWorker, findActiveLinkForWorker } from "../links/service";
import { writtenIn } from "./language";

// Messages belong to the link: ending it deletes the conversation (contract 12.6).
onLinkEnded(async (tx, link) => {
  await tx.delete(chatMessages).where(eq(chatMessages.linkId, link.id));
});

type Row = typeof chatMessages.$inferSelect;
export type ChatLink = { id: string; sponsorId: string; workerId: string };

/** The active link the user may chat on: a sponsor names the worker, a worker has one link. */
export async function resolveChatLink(
  db: Db,
  user: { id: string; role: string },
  workerId?: string,
): Promise<ChatLink> {
  if (user.role === "sponsor") {
    if (!workerId) throw notFound();
    return assertSponsorCanAccessWorker(db, user.id, workerId);
  }
  const row = await findActiveLinkForWorker(db, user.id);
  if (!row) throw notFound("link_not_found");
  return row.link;
}

async function assertLinkActive(db: Db, linkId: string) {
  const [row] = await db
    .select({ id: sponsorWorkerLinks.id })
    .from(sponsorWorkerLinks)
    .where(and(eq(sponsorWorkerLinks.id, linkId), eq(sponsorWorkerLinks.status, "active")));
  if (!row) throw notFound("link_not_found");
}

const otherSide = (link: ChatLink, userId: string) =>
  link.sponsorId === userId ? link.workerId : link.sponsorId;

async function localeOf(db: Db, userId: string) {
  const [row] = await db.select({ locale: users.locale }).from(users).where(eq(users.id, userId));
  return normalizeLocale(row?.locale ?? "ar");
}

/** Cursor = "<iso time>_<id>", newest first. */
function parseBefore(before?: string) {
  if (!before) return null;
  const i = before.lastIndexOf("_");
  const at = new Date(before.slice(0, i));
  const id = before.slice(i + 1);
  if (i < 0 || Number.isNaN(at.getTime())) throw badRequest("invalid_cursor");
  return { at, id };
}

/**
 * Returns `rows` translated into `lang`, using stored translations and
 * translating (then storing) the missing ones in one call. A failed
 * translation leaves `translated` null; the reader then sees the original,
 * marked as not translated, until a later read succeeds.
 */
async function withTranslations(
  db: Db,
  translator: Translator | null,
  rows: Row[],
  lang: string,
): Promise<ChatMessage[]> {
  const foreign = rows.filter((r) => r.sourceLang !== lang);
  const known = new Map<string, { text: string; provider: TranslationProvider }>();
  if (foreign.length) {
    const stored = await db
      .select()
      .from(chatTranslations)
      .where(
        and(
          inArray(
            chatTranslations.messageId,
            foreign.map((r) => r.id),
          ),
          eq(chatTranslations.lang, lang),
        ),
      );
    for (const t of stored) known.set(t.messageId, t);
  }

  const missing = foreign.filter((r) => !known.has(r.id));
  if (translator && missing.length) {
    // One request per source language.
    const bySource = new Map<string, Row[]>();
    for (const r of missing) bySource.set(r.sourceLang, [...(bySource.get(r.sourceLang) ?? []), r]);
    for (const [from, group] of bySource) {
      try {
        const out = await translator.translate(
          group.map((r) => r.body),
          from,
          lang,
        );
        // An empty answer counts as failed: the reader sees nothing but this text.
        const values = group.flatMap((r, i) => {
          const text = out.texts[i];
          return text?.trim() ? [{ messageId: r.id, lang, text, provider: out.provider }] : [];
        });
        if (!values.length) continue;
        await db.insert(chatTranslations).values(values).onConflictDoNothing();
        for (const v of values) known.set(v.messageId, v);
      } catch (err) {
        console.error("[chat] translation failed", err);
      }
    }
  }

  return rows.map((r) => ({
    id: r.id,
    linkId: r.linkId,
    senderId: r.senderId,
    body: r.body,
    sourceLang: r.sourceLang,
    translated: known.get(r.id)?.text ?? null,
    translatedBy: known.get(r.id)?.provider ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function listMessages(
  db: Db,
  translator: Translator | null,
  speaker: Speaker | null,
  link: ChatLink,
  reader: { id: string; locale: string },
  before?: string,
): Promise<ChatPage> {
  const lang = normalizeLocale(reader.locale);
  const cursor = parseBefore(before);
  // Postgres keeps microseconds but the cursor (a JS Date) only milliseconds, so
  // order and compare on the millisecond, with the id as tie-breaker.
  const ms = sql<Date>`date_trunc('milliseconds', ${chatMessages.createdAt})`;
  const rows = await db
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.linkId, link.id),
        cursor
          ? or(lt(ms, cursor.at), and(eq(ms, cursor.at), lt(chatMessages.id, cursor.id)))
          : undefined,
      ),
    )
    .orderBy(desc(ms), desc(chatMessages.id))
    .limit(CHAT_PAGE_SIZE + 1);
  const page = rows.slice(0, CHAT_PAGE_SIZE);
  const last = page.at(-1);
  const messages = await withTranslations(db, translator, page, lang);
  // Translating takes time: if the link ended meanwhile, its messages are gone.
  await assertLinkActive(db, link.id);
  return {
    messages,
    nextBefore:
      rows.length > CHAT_PAGE_SIZE && last ? `${last.createdAt.toISOString()}_${last.id}` : null,
    lang,
    listen: speaker?.speaks(lang) ?? false,
  };
}

/**
 * Reads a message from the other side aloud: the same text the reader sees, in
 * their language. Every call is paid, and nothing is stored: a message has one
 * reader, whose phone keeps the recording while the chat is open.
 */
export async function speakMessage(
  db: Db,
  translator: Translator | null,
  speaker: Speaker | null,
  link: ChatLink,
  reader: { id: string; locale: string },
  messageId: string,
): Promise<ChatSpeech> {
  const lang = normalizeLocale(reader.locale);
  if (!speaker?.speaks(lang)) throw new ApiError(503, "speech_unavailable");
  const [row] = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.id, messageId), eq(chatMessages.linkId, link.id)));
  if (!row) throw notFound("message_not_found");
  if (row.senderId === reader.id) throw badRequest("own_message");
  const [message] = await withTranslations(db, translator, [row], lang);
  const text = row.sourceLang === lang ? row.body : message?.translated;
  if (!text) throw new ApiError(503, "translation_unavailable");
  let clip: ChatSpeech;
  try {
    clip = await speaker.speak(text);
  } catch (err) {
    console.error("[chat] speech failed", err);
    throw new ApiError(503, "speech_failed");
  }
  // Speaking takes time: if the link ended meanwhile, the message is gone.
  await assertLinkActive(db, link.id);
  return clip;
}

/**
 * Stores the message with the language it is written in, translates it for the other
 * side (best effort) and announces it, so the realtime channel and push can
 * deliver it. Returns the sender's view.
 */
export async function sendMessage(
  db: Db,
  translator: Translator | null,
  link: ChatLink,
  sender: { id: string; name: string; locale: string },
  body: string,
): Promise<ChatMessage> {
  const sourceLang = await writtenIn(body, normalizeLocale(sender.locale), translator);
  // Lock the link row so endLink cannot finish between the check and the
  // insert and leave a message behind on an ended link.
  const row = await db.transaction(async (tx) => {
    const [active] = await tx
      .select({ id: sponsorWorkerLinks.id })
      .from(sponsorWorkerLinks)
      .where(and(eq(sponsorWorkerLinks.id, link.id), eq(sponsorWorkerLinks.status, "active")))
      .for("update");
    if (!active) throw notFound("link_not_found");
    const [inserted] = await tx
      .insert(chatMessages)
      .values({ linkId: link.id, senderId: sender.id, body, sourceLang })
      .returning();
    if (!inserted) throw new Error("insert failed");
    return inserted;
  });

  const recipientId = otherSide(link, sender.id);
  const [forRecipient] = await withTranslations(
    db,
    translator,
    [row],
    await localeOf(db, recipientId),
  );
  const [forSender] = await withTranslations(db, null, [row], sourceLang);
  if (!forRecipient || !forSender) throw new Error("unreachable");

  // Translating takes time: if the link ended meanwhile, the message is already
  // deleted with it, so it must not be delivered or pushed.
  await assertLinkActive(db, link.id);

  void emit("chatMessage", {
    recipientId,
    senderId: sender.id,
    senderName: sender.name,
    forRecipient,
    forSender,
  });
  return forSender;
}

/**
 * Reports a message the other side of the link sent (App Store 1.2, Google
 * Play UGC). The text is copied into the report. Reporting the same message
 * twice is a no-op.
 */
export async function reportMessage(
  db: Db,
  link: ChatLink,
  reporterId: string,
  messageId: string,
  reason?: string,
) {
  const [message] = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.id, messageId), eq(chatMessages.linkId, link.id)));
  if (!message) throw notFound("message_not_found");
  if (message.senderId === reporterId) throw badRequest("own_message");
  await db
    .insert(chatReports)
    .values({
      messageId,
      reporterId,
      reportedId: message.senderId,
      body: message.body,
      reason: reason || null,
    })
    .onConflictDoNothing();
}

/** Admin: reports, open ones first, newest first. */
export async function listReports(db: Db): Promise<ChatReport[]> {
  const rows = await db
    .select()
    .from(chatReports)
    .orderBy(sql`${chatReports.status} = 'resolved'`, desc(chatReports.createdAt))
    .limit(200);
  const ids = [...new Set(rows.flatMap((r) => [r.reporterId, r.reportedId]))];
  const people = ids.length
    ? await db
        .select({
          id: users.id,
          name: users.name,
          role: users.role,
          suspendedAt: users.suspendedAt,
        })
        .from(users)
        .where(inArray(users.id, ids))
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const party = (id: string) => {
    const p = byId.get(id);
    return {
      id,
      name: p?.name ?? "",
      role: p?.role === "worker" ? ("worker" as const) : ("sponsor" as const),
      suspended: Boolean(p?.suspendedAt),
    };
  };
  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    reason: r.reason,
    inChat: r.messageId !== null,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    reporter: party(r.reporterId),
    reported: party(r.reportedId),
  }));
}

/** Admin: marks a report handled. */
export async function resolveReport(db: Db, id: string) {
  const [row] = await db
    .update(chatReports)
    .set({ status: "resolved", resolvedAt: new Date() })
    .where(eq(chatReports.id, id))
    .returning({ id: chatReports.id });
  if (!row) throw notFound("report_not_found");
}

/**
 * Admin: removes a reported message from the chat, for both sides, and closes
 * every report about it (Apple 1.2: act on objectionable content). The reports
 * keep their copy of the text; the admin can still suspend the sender.
 */
export async function removeReportedMessage(db: Db, id: string) {
  const removed = await db.transaction(async (tx) => {
    const [report] = await tx
      .select({ messageId: chatReports.messageId })
      .from(chatReports)
      .where(eq(chatReports.id, id));
    if (!report) throw notFound("report_not_found");
    // Lock the message before touching its reports: ending the link deletes the
    // messages first and then clears their reports, so the same order means the
    // two wait for each other instead of deadlocking. Gone already (removed
    // before, or the link ended): only the report is left to close.
    const [message] = report.messageId
      ? await tx
          .select({
            id: chatMessages.id,
            linkId: chatMessages.linkId,
            sponsorId: sponsorWorkerLinks.sponsorId,
            workerId: sponsorWorkerLinks.workerId,
          })
          .from(chatMessages)
          .innerJoin(sponsorWorkerLinks, eq(sponsorWorkerLinks.id, chatMessages.linkId))
          .where(eq(chatMessages.id, report.messageId))
          .for("update", { of: chatMessages })
      : [];
    // This report and, before the delete clears their messageId, the message's other reports.
    await tx
      .update(chatReports)
      .set({ status: "resolved", resolvedAt: new Date() })
      .where(
        and(
          message
            ? or(eq(chatReports.id, id), eq(chatReports.messageId, message.id))
            : eq(chatReports.id, id),
          eq(chatReports.status, "open"),
        ),
      );
    if (!message) return null;
    await tx.delete(chatMessages).where(eq(chatMessages.id, message.id));
    return message;
  });
  // Open chats on both sides drop it now; the next reload would too.
  if (removed) {
    void emit("chatMessageRemoved", {
      linkId: removed.linkId,
      messageId: removed.id,
      sponsorId: removed.sponsorId,
      workerId: removed.workerId,
    });
  }
}

/** Reports are kept one year (privacy policy), then deleted by the daily job. */
export const REPORT_RETENTION_DAYS = 365;

export async function purgeOldReports(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - REPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const deleted = await db
    .delete(chatReports)
    .where(lt(chatReports.createdAt, cutoff))
    .returning({ id: chatReports.id });
  return deleted.length;
}
