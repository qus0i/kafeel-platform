import { format, getMessages, type Messages, resolveLocale } from "@kafeel/i18n";
import { formatMinor } from "@kafeel/shared";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { pushTokens, sessions, users } from "../../db/schema";
import { on } from "../../lib/events";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const CHUNK = 100;

export type PushTransport = typeof fetch;

export async function registerToken(
  db: Db,
  userId: string,
  sessionId: string,
  token: string,
  platform: "ios" | "android",
) {
  await db
    .insert(pushTokens)
    .values({ token, userId, sessionId, platform })
    .onConflictDoUpdate({
      target: pushTokens.token,
      set: { userId, sessionId, platform, updatedAt: new Date() },
    });
}

/** Only the owner can remove a token (sign-out on that device). */
export async function removeToken(db: Db, userId: string, token: string) {
  const [row] = await db.select().from(pushTokens).where(eq(pushTokens.token, token));
  if (row?.userId === userId) await db.delete(pushTokens).where(eq(pushTokens.token, token));
}

type Message = (m: Messages) => { title: string; body: string };

/**
 * Sends a push to every device of each user, in that user's language. Text is
 * built per recipient from packages/i18n, so a worker reads it in hers.
 */
export async function sendPush(
  db: Db,
  userIds: string[],
  message: Message,
  opts: { fetchFn?: PushTransport; accessToken?: string } = {},
) {
  if (userIds.length === 0) return;
  const rows = await db
    .select({ token: pushTokens.token, locale: users.locale })
    .from(pushTokens)
    .innerJoin(users, eq(users.id, pushTokens.userId))
    // Only devices still signed in: an expired session's phone shows the sign-in screen.
    .innerJoin(sessions, eq(sessions.id, pushTokens.sessionId))
    .where(and(inArray(pushTokens.userId, userIds), gt(sessions.expiresAt, sql`now()`)));
  if (rows.length === 0) return;

  const pushes = rows.map((r) => {
    const { title, body } = message(getMessages(resolveLocale(r.locale)));
    return { to: r.token, title, body, sound: "default", channelId: "default" };
  });

  const fetchFn = opts.fetchFn ?? fetch;
  for (let i = 0; i < pushes.length; i += CHUNK) {
    const batch = pushes.slice(i, i + CHUNK);
    const res = await fetchFn(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(opts.accessToken ? { authorization: `Bearer ${opts.accessToken}` } : {}),
      },
      body: JSON.stringify(batch),
    });
    if (!res.ok) throw new Error(`expo push ${res.status}`);
    const { data } = (await res.json()) as {
      data?: { status: string; details?: { error?: string } }[];
    };
    // Tickets come back in request order; forget devices that uninstalled the app.
    const gone = (data ?? [])
      .map((ticket, j) => (ticket.details?.error === "DeviceNotRegistered" ? batch[j]?.to : null))
      .filter((t): t is string => !!t);
    if (gone.length) await db.delete(pushTokens).where(inArray(pushTokens.token, gone));
  }
}

async function nameOf(db: Db, id: string) {
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, id));
  return u?.name ?? "";
}

/**
 * Wires app events to pushes. Called once at startup; returns a function that
 * unsubscribes (tests). Nothing here reveals a location, a message text or a
 * receipt: only that something happened (and, for a recorded salary, its month
 * and amount, so the worker sees what was recorded).
 */
export function startNotifications(
  db: Db,
  opts: { fetchFn?: PushTransport; accessToken?: string } = {},
) {
  const send = (ids: string[], m: Message) => sendPush(db, ids, m, opts);
  const offs = [
    on("linked", async (e) => {
      const worker = await nameOf(db, e.workerId);
      await send([e.sponsorId], (m) => ({
        title: m.notify.linkedTitle,
        body: format(m.notify.linkedBody, { worker }),
      }));
    }),
    on("linkEnded", async (e) => {
      const other = e.endedBy === e.sponsorId ? e.workerId : e.sponsorId;
      const name = await nameOf(db, e.endedBy);
      await send([other], (m) => ({
        title: m.notify.linkEndedTitle,
        body: format(m.notify.linkEndedBody, { name }),
      }));
    }),
    on("consentChanged", async (e) => {
      const worker = await nameOf(db, e.workerId);
      await send([e.sponsorId], (m) =>
        e.granted
          ? {
              title: m.notify.consentGrantedTitle,
              body: format(m.notify.consentGrantedBody, { worker }),
            }
          : {
              title: m.notify.consentWithdrawnTitle,
              body: format(m.notify.consentWithdrawnBody, { worker }),
            },
      );
    }),
    // Only who wrote: the text stays out of Apple's and Google's push services.
    on("chatMessage", async (e) => {
      await send([e.recipientId], (m) => ({
        title: m.notify.chatTitle,
        body: format(m.notify.chatBody, { name: e.senderName }),
      }));
    }),
    // Only the request needs a push: the worker may not have the app open.
    on("screenSession", async ({ session }) => {
      if (session.status !== "requested") return;
      await send([session.workerId], (m) => ({
        title: m.notify.screenTitle,
        body: format(m.notify.screenBody, { name: session.sponsorName }),
      }));
    }),
    on("subscriptionActivated", async (e) => {
      await send([e.sponsorId], (m) => ({
        title: m.notify.subscriptionTitle,
        body: format(m.notify.subscriptionBody, { date: e.endsAt.toISOString().slice(0, 10) }),
      }));
    }),
    on("salaryRecorded", async (e) => {
      const sponsor = await nameOf(db, e.sponsorId);
      await send([e.workerId], (m) => ({
        title: m.notify.salaryTitle,
        body: format(m.notify.salaryBody, {
          sponsor,
          month: e.month,
          amount: formatMinor(e.amountMinor, e.currency),
          currency: e.currency,
        }),
      }));
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
