import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import type { Env } from "../env";

/**
 * Talks to the self-hosted LiveKit server for screen sharing. Tokens are
 * short-lived: they are only needed to connect, and LiveKit refreshes them for
 * participants that stay connected, so a leaked token is useless minutes later.
 */
export type ScreenRelay = {
  /** Public wss:// URL the phones connect to. */
  url: string;
  /** The worker may only publish her screen; the sponsor may only watch. */
  token(input: {
    room: string;
    identity: string;
    name: string;
    role: "publisher" | "viewer";
  }): Promise<string>;
  /**
   * Creates the room for an accepted session. The server runs with
   * `auto_create: false`, so a token alone cannot reopen a room that was closed.
   */
  openRoom(room: string): Promise<void>;
  /** Disconnects everyone and closes the room. Best effort: a missing room is fine. */
  closeRoom(room: string): Promise<void>;
};

const TOKEN_TTL = "5m";

export function createScreenRelay(
  env: Pick<Env, "LIVEKIT_URL" | "LIVEKIT_API_KEY" | "LIVEKIT_API_SECRET">,
): ScreenRelay | null {
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = env;
  if (!url || !key || !secret) return null;
  const rooms = new RoomServiceClient(url.replace(/^ws/, "http"), key, secret);
  return {
    url,
    async token({ room, identity, name, role }) {
      const at = new AccessToken(key, secret, { identity, name, ttl: TOKEN_TTL });
      at.addGrant({
        room,
        roomJoin: true,
        roomCreate: false,
        canPublish: role === "publisher",
        canPublishSources: role === "publisher" ? [TrackSource.SCREEN_SHARE] : [],
        canSubscribe: role === "viewer",
        canPublishData: false,
        canUpdateOwnMetadata: false,
        recorder: false,
      });
      return at.toJwt();
    },
    async openRoom(room) {
      await rooms.createRoom({ name: room, emptyTimeout: 60, maxParticipants: 2 });
    },
    async closeRoom(room) {
      try {
        await rooms.deleteRoom(room);
      } catch (err) {
        console.warn("[screen] closing room failed", room, err);
      }
    },
  };
}
