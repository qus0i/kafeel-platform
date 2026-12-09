import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";

/**
 * Real-time channel for chat and live notifications. Authentication and
 * per-conversation rooms are added with the chat module.
 */
export function attachRealtime(httpServer: HttpServer, corsOrigins: string[]) {
  const io = new Server(httpServer, {
    path: "/realtime",
    cors: { origin: corsOrigins },
  });

  io.on("connection", (socket) => {
    socket.emit("hello", { connectedAt: new Date().toISOString() });
  });

  return io;
}
