import {
  type ChatMessage,
  chatMessageSchema,
  type ScreenSession,
  screenSessionSchema,
} from "@kafeel/shared";
import { Platform } from "react-native";
import { io, type Socket } from "socket.io-client";
import { authClient } from "./auth";
import { API_URL } from "./config";

type Listener = {
  chat?: (message: ChatMessage) => void;
  /** A moderator removed a chat message: drop it from the screen. */
  chatRemoved?: (messageId: string) => void;
  screen?: (session: ScreenSession) => void;
  /** A link of this user ended (its chat is gone). */
  linkEnded?: (linkId: string) => void;
  /** Called on every connection: anything sent before it is not replayed, so reload. */
  connected?: () => void;
};

let socket: Socket | null = null;
const listeners = new Set<Listener>();

/**
 * One shared socket to the API's /realtime channel, open while any screen is
 * listening and closed when the last one leaves. Native apps send the session
 * cookie in the handshake; the browser sends its own cookie.
 */
function connect() {
  if (socket) return;
  const web = Platform.OS === "web";
  socket = io(API_URL, {
    path: "/realtime",
    transports: ["websocket"],
    withCredentials: web,
    auth: web ? undefined : async (cb) => cb({ cookie: await authClient.getCookie() }),
  });
  socket.on("chat:message", (raw: unknown) => {
    const parsed = chatMessageSchema.safeParse(raw);
    if (parsed.success) for (const l of listeners) l.chat?.(parsed.data);
  });
  socket.on("chat:removed", (raw: { messageId?: unknown }) => {
    if (typeof raw?.messageId === "string") {
      for (const l of listeners) l.chatRemoved?.(raw.messageId);
    }
  });
  socket.on("screen:session", (raw: unknown) => {
    const parsed = screenSessionSchema.safeParse(raw);
    if (parsed.success) for (const l of listeners) l.screen?.(parsed.data);
  });
  socket.on("link:ended", (raw: { linkId?: unknown }) => {
    if (typeof raw?.linkId === "string") for (const l of listeners) l.linkEnded?.(raw.linkId);
  });
  // Every connection, the first included: the history fetched before the socket
  // joined its room may miss a message, and nothing is replayed after an outage.
  socket.on("connect", () => {
    for (const l of listeners) l.connected?.();
  });
}

/** Subscribes to real-time events; returns the unsubscribe. */
export function listen(listener: Listener) {
  listeners.add(listener);
  connect();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && socket) {
      socket.disconnect();
      socket = null;
    }
  };
}
