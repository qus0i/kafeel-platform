import { CHAT_PAGE_SIZE, type ChatMessage, normalizeLocale } from "@kafeel/shared";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { chatMessages, chatTranslations, sponsorWorkerLinks, users } from "../../db/schema";
import { emit } from "../../lib/events";
import { badRequest, notFound } from "../../lib/http";
import type { Translator } from "../../lib/translator";
import { onLinkEnded } from "../links/events";
import { assertSponsorCanAccessWorker, findActiveLinkForWorker } from "../links/service";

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
 * translation leaves `translated` null; the reader still sees the original.
 */
async function withTranslations(
  db: Db,
  translator: Translator | null,
  rows: Row[],
  lang: string,
): Promise<ChatMessage[]> {
  const foreign = rows.filter((r) => r.sourceLang !== lang);
  const known = new Map<string, string>();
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
    for (const t of stored) known.set(t.messageId, t.text);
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
        const values = group.map((r, i) => ({
          messageId: r.id,
          lang,
          text: out.texts[i] ?? "",
          provider: out.provider,
        }));
        await db.insert(chatTranslations).values(values).onConflictDoNothing();
        for (const v of values) known.set(v.messageId, v.text);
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
    translated: known.get(r.id) ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function listMessages(
  db: Db,
  translator: Translator | null,
  link: ChatLink,
  reader: { id: string; locale: string },
  before?: string,
) {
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
  const messages = await withTranslations(db, translator, page, normalizeLocale(reader.locale));
  // Translating takes time: if the link ended meanwhile, its messages are gone.
  await assertLinkActive(db, link.id);
  return {
    messages,
    nextBefore:
      rows.length > CHAT_PAGE_SIZE && last ? `${last.createdAt.toISOString()}_${last.id}` : null,
  };
}

/**
 * Stores the message in the sender's language, translates it for the other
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
  const sourceLang = normalizeLocale(sender.locale);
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
