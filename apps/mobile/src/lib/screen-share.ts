import { type ScreenSession, screenJoinResponseSchema } from "@kafeel/shared";
import { Room, RoomEvent, Track } from "livekit-client";
import { useSyncExternalStore } from "react";
import { api, apiVoid } from "./api";
import { ensureLiveKit } from "./livekit";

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
  set({ status: "starting", sessionId });
  try {
    const join = await api(`/v1/screen/sessions/${sessionId}/accept`, screenJoinResponseSchema, {
      method: "POST",
    });
    ensureLiveKit();
    const r = new Room();
    room = r;
    // The sponsor or the server ended it, or the connection dropped for good.
    r.on(RoomEvent.Disconnected, () => {
      if (room === r) void stopScreenShare();
    });
    // She stopped it from Android's own notification.
    r.on(RoomEvent.LocalTrackUnpublished, (pub) => {
      if (pub.source === Track.Source.ScreenShare && room === r) void stopScreenShare();
    });
    await r.connect(join.url, join.token);
    await r.localParticipant.setScreenShareEnabled(true, { audio: false });
    set({ status: "sharing", session: join.session });
  } catch (err) {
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
  set({ status: "idle" });
  await r?.disconnect().catch(() => undefined);
  if (id) await apiVoid(`/v1/screen/sessions/${id}/end`, { method: "POST" }).catch(() => undefined);
}
