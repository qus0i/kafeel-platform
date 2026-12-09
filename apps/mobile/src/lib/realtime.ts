import { type ChatMessage, chatMessageSchema } from "@kafeel/shared";
import { Platform } from "react-native";
import { io, type Socket } from "socket.io-client";
import { authClient } from "./auth";
import { API_URL } from "./config";

type Listener = (message: ChatMessage) => void;

let socket: Socket | null = null;
const listeners = new Set<Listener>();

/**
 * One shared socket to the API's /realtime channel, opened while a chat screen
 * is listening and closed when the last one leaves. Native apps send the
 * session cookie in the handshake; the browser sends its own cookie.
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
    if (parsed.success) for (const l of listeners) l(parsed.data);
  });
}

/** Calls `listener` for every chat message sent or received; returns an unsubscribe. */
export function onChatMessage(listener: Listener) {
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
