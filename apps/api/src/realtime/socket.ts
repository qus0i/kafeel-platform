import type { Server as HttpServer } from "node:http";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { Server } from "socket.io";
import type { Db } from "../db/client";
import { sessions, users } from "../db/schema";
import { on } from "../lib/events";
import type { Auth } from "../modules/auth/auth";
import { hasActiveSubscription } from "../modules/billing/service";

/**
 * Real-time channel (path /realtime). The phone connects with its session
 * cookie in `auth.cookie` (or a Cookie header on the web) and joins its own
 * room, `user:<id>`. It carries new chat messages, each already in the
 * receiving user's language, removed messages, link endings and screen-share
 * session changes.
 * The REST API stays the source of truth, so a missed event is only a delay
 * until the next reload.
 *
 * A socket outlives the request that opened it, so before anything private is
 * sent, each receiving socket's session is checked again: signed out, expired,
 * or suspended (which deletes sessions) means it is disconnected instead.
 */
export function attachRealtime(httpServer: HttpServer, corsOrigins: string[], auth: Auth, db: Db) {
  const io = new Server(httpServer, {
    path: "/realtime",
    cors: { origin: corsOrigins, credentials: true },
  });

  io.use(async (socket, next) => {
    try {
      const headers = new Headers();
      const fromAuth = (socket.handshake.auth as { cookie?: unknown } | undefined)?.cookie;
      const cookie = typeof fromAuth === "string" ? fromAuth : socket.handshake.headers.cookie;
      if (cookie) headers.set("cookie", cookie);
      const session = await auth.api.getSession({ headers });
      const user = session?.user;
      if (!user || user.suspendedAt || (user.role !== "sponsor" && user.role !== "worker")) {
        return next(new Error("unauthorized"));
      }
      socket.data.userId = user.id;
      socket.data.sessionId = session.session.id;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    void socket.join(`user:${socket.data.userId}`);
  });

  /** Sends `payload` to the user's sockets whose session is still valid; drops the rest. */
  async function deliver(userId: string, event: string, payload: unknown) {
    const targets = await io.in(`user:${userId}`).fetchSockets();
    if (!targets.length) return;
    const valid = await db
      .select({ id: sessions.id })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          inArray(
            sessions.id,
            targets.map((s) => s.data.sessionId as string),
          ),
          gt(sessions.expiresAt, new Date()),
          isNull(users.suspendedAt),
        ),
      );
    const ok = new Set(valid.map((v) => v.id));
    for (const s of targets) {
      if (ok.has(s.data.sessionId)) s.emit(event, payload);
      else s.disconnect(true);
    }
  }

  /** Chat content stays out of reach of a sponsor without a subscription, as in the REST API. */
  async function mayReadChat(userId: string) {
    const [u] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
    return u?.role !== "sponsor" || hasActiveSubscription(db, userId);
  }

  const off = on("chatMessage", async (e) => {
    const send = async (userId: string, message: unknown) => {
      if (await mayReadChat(userId)) await deliver(userId, "chat:message", message);
    };
    await Promise.all([send(e.recipientId, e.forRecipient), send(e.senderId, e.forSender)]);
  });
  // An open chat drops a message a moderator removed. Only ids: nothing private.
  const offRemoved = on("chatMessageRemoved", async (e) => {
    const payload = { linkId: e.linkId, messageId: e.messageId };
    await Promise.all([
      deliver(e.sponsorId, "chat:removed", payload),
      deliver(e.workerId, "chat:removed", payload),
    ]);
  });
  // Lets an open chat close at once when either side ends the link.
  const offLink = on("linkEnded", async (e) => {
    await Promise.all([
      deliver(e.sponsorId, "link:ended", { linkId: e.linkId }),
      deliver(e.workerId, "link:ended", { linkId: e.linkId }),
    ]);
  });
  const offScreen = on("screenSession", async ({ session }) => {
    await Promise.all([
      deliver(session.sponsorId, "screen:session", session),
      deliver(session.workerId, "screen:session", session),
    ]);
  });
  io.on("close", () => {
    off();
    offRemoved();
    offLink();
    offScreen();
  });

  return io;
}
