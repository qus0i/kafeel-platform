import { format, getMessages, type Messages, resolveLocale } from "@kafeel/i18n";
import { formatMinor } from "@kafeel/shared";
import { and, eq, gt, inArray, type SQL, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { pushTokens, sessions, users } from "../../db/schema";
import { on } from "../../lib/events";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const CHUNK = 100;

export type PushTransport = typeof fetch;
export type PushOptions = { fetchFn?: PushTransport; accessToken?: string };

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

type Message = (m: Messages) => { title: string; body: string; data?: Record<string, string> };

/**
 * Sends a push to every device of each user, in that user's language. Text is
 * built per recipient from packages/i18n, so a worker reads it in hers.
 */
export async function sendPush(
  db: Db,
  userIds: string[],
  message: Message,
  opts: PushOptions = {},
) {
  if (userIds.length === 0) return;
  for (const batch of await pushesFor(db, inArray(pushTokens.userId, userIds), message)) {
    await sendBatch(db, batch, opts);
  }
}

/**
 * Sends a push to every signed-in device of one app (role = app; Expo refuses a
 * request that mixes devices of two apps). A failed batch is logged and the
 * rest still goes out. Returns how many devices Expo accepted it for.
 */
export async function broadcastPush(
  db: Db,
  to: { role: "sponsor" | "worker"; platform?: "ios" | "android" },
  message: Message,
  opts: PushOptions = {},
): Promise<number> {
  const devices = and(
    eq(users.role, to.role),
    to.platform ? eq(pushTokens.platform, to.platform) : undefined,
  );
  let accepted = 0;
  for (const batch of await pushesFor(db, devices, message)) {
    try {
      accepted += await sendBatch(db, batch, opts);
    } catch (err) {
      console.error("[notify] broadcast batch failed", err);
    }
  }
  return accepted;
}

type Push = { to: string } & ReturnType<Message>;

/** One push per matching device, in batches of the size Expo accepts. */
async function pushesFor(db: Db, devices: SQL | undefined, message: Message): Promise<Push[][]> {
  const rows = await db
    .select({ token: pushTokens.token, locale: users.locale })
    .from(pushTokens)
    .innerJoin(users, eq(users.id, pushTokens.userId))
    // Only devices still signed in: an expired session's phone shows the sign-in screen.
    .innerJoin(sessions, eq(sessions.id, pushTokens.sessionId))
    .where(and(devices, gt(sessions.expiresAt, sql`now()`)));

  const pushes = rows.map((r) => ({
    to: r.token,
    ...message(getMessages(resolveLocale(r.locale))),
    sound: "default",
    channelId: "default",
  }));
  const batches: Push[][] = [];
  for (let i = 0; i < pushes.length; i += CHUNK) batches.push(pushes.slice(i, i + CHUNK));
  return batches;
}

/** Sends one batch and forgets devices that uninstalled the app. Returns how many were accepted. */
async function sendBatch(db: Db, batch: Push[], opts: PushOptions): Promise<number> {
  const res = await (opts.fetchFn ?? fetch)(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      ...(opts.accessToken ? { authorization: `Bearer ${opts.accessToken}` } : {}),
    },
    body: JSON.stringify(batch),
  });
  if (!res.ok) throw new Error(`expo push ${res.status}`);
  const { data = [] } = (await res.json()) as {
    data?: { status: string; details?: { error?: string } }[];
  };
  // Tickets come back in request order.
  const gone = data
    .map((ticket, j) => (ticket.details?.error === "DeviceNotRegistered" ? batch[j]?.to : null))
    .filter((t): t is string => !!t);
  // Any other refusal is a fault on our side (credentials, a bad message). Only
  // the code is logged: Expo's text can hold the device's token.
  const refused = data
    .filter((ticket) => ticket.status !== "ok")
    .map((ticket) => ticket.details?.error ?? "no error code")
    .filter((code) => code !== "DeviceNotRegistered");
  if (refused.length) {
    console.error(`[notify] Expo refused ${refused.length} pushes: ${[...new Set(refused)]}`);
  }
  if (gone.length) await db.delete(pushTokens).where(inArray(pushTokens.token, gone));
  return data.filter((ticket) => ticket.status === "ok").length;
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
export function startNotifications(db: Db, opts: PushOptions = {}) {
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
      const name = e.endedByName ?? (await nameOf(db, e.endedBy));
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
