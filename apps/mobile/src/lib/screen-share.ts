import {
  type ScreenSession,
  screenJoinResponseSchema,
  screenSessionResponseSchema,
} from "@kafeel/shared";
import { Room, RoomEvent, Track } from "livekit-client";
import { useSyncExternalStore } from "react";
import { api, apiVoid } from "./api";
import { ensureLiveKit } from "./livekit";
import { listen } from "./realtime";

/**
 * The worker's side of screen sharing. One session at a time, kept outside any
 * screen so it continues while she uses other apps (Android keeps it alive with
 * a foreground service and shows its own "sharing" notice). Nothing is
 * recorded: the stream goes through LiveKit to the sponsor only.
 */
type State =
  | { status: "idle" }
  | { status: "starting"; sessionId: string }
  | { status: "sharing"; session: ScreenSession };

let state: State = { status: "idle" };
let room: Room | null = null;
/** Bumped by every stop: a start that sees a newer value was cancelled and cleans up. */
let generation = 0;
let stopListening: (() => void) | null = null;
const subscribers = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const s of subscribers) s();
}

export function useScreenShare() {
  return useSyncExternalStore(
    (cb) => {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    () => state,
  );
}

/** Accepts the request and starts sending her screen. Throws if she cancels the system prompt. */
export async function acceptScreenShare(sessionId: string) {
  if (state.status !== "idle") return;
  const gen = generation;
  const cancelled = () => gen !== generation;
  set({ status: "starting", sessionId });
  // The sponsor (or the link ending) can stop it at any point, even before the
  // room is joined: follow the session and stop as soon as it is over.
  stopListening = listen({
    screen: (s) => {
      if (s.id === sessionId && s.status !== "requested" && s.status !== "active") {
        void stopScreenShare();
      }
    },
    linkEnded: () => void stopScreenShare(),
  });
  let r: Room | null = null;
  try {
    const join = await api(`/v1/screen/sessions/${sessionId}/accept`, screenJoinResponseSchema, {
      method: "POST",
    });
    if (cancelled()) throw new Error("cancelled");
    ensureLiveKit();
    const created = new Room();
    r = created;
    room = created;
    // The sponsor or the server ended it, or the connection dropped for good.
    created.on(RoomEvent.Disconnected, () => {
      if (room === created) void stopScreenShare();
    });
    // She stopped it from Android's own notification.
    created.on(RoomEvent.LocalTrackUnpublished, (pub) => {
      if (pub.source === Track.Source.ScreenShare && room === created) void stopScreenShare();
    });
    await created.connect(join.url, join.token);
    if (cancelled()) throw new Error("cancelled");
    await created.localParticipant.setScreenShareEnabled(true, { audio: false });
    if (cancelled()) throw new Error("cancelled");
    // An end event may have been missed while the socket was connecting.
    const latest = await api(`/v1/screen/sessions/${sessionId}`, screenSessionResponseSchema);
    if (cancelled()) throw new Error("cancelled");
    if (latest.session.status !== "active") throw new Error("session over");
    set({ status: "sharing", session: join.session });
  } catch (err) {
    // A stop that already ran has reset the state and told the server; only the
    // room this start created is left to close.
    if (cancelled()) {
      await r?.disconnect().catch(() => undefined);
      return;
    }
    await stopScreenShare(sessionId);
    throw err;
  }
}

/** Stops sharing now and tells the server, which closes the room for the sponsor too. */
export async function stopScreenShare(sessionId?: string) {
  const id =
    sessionId ??
    (state.status === "sharing"
      ? state.session.id
      : state.status === "starting"
        ? state.sessionId
        : null);
  const r = room;
  room = null;
  generation++;
  stopListening?.();
  stopListening = null;
  set({ status: "idle" });
  await r?.disconnect().catch(() => undefined);
  if (id) await apiVoid(`/v1/screen/sessions/${id}/end`, { method: "POST" }).catch(() => undefined);
}
