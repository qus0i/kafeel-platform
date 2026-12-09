import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { on } from "../lib/events";
import type { Auth } from "../modules/auth/auth";

/**
 * Real-time channel (path /realtime). The phone connects with its session
 * cookie in `auth.cookie` (or a Cookie header on the web) and joins its own
 * room, `user:<id>`. Today it carries new chat messages, each already in the
 * receiving user's language; the REST API stays the source of truth, so a
 * missed event is only a delay until the next reload.
 */
export function attachRealtime(httpServer: HttpServer, corsOrigins: string[], auth: Auth) {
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
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    void socket.join(`user:${socket.data.userId}`);
  });

  const off = on("chatMessage", async (e) => {
    io.to(`user:${e.recipientId}`).emit("chat:message", e.forRecipient);
    io.to(`user:${e.senderId}`).emit("chat:message", e.forSender);
  });
  io.on("close", off);

  return io;
}
