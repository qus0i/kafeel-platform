import {
  type ScreenSession,
  screenJoinResponseSchema,
  screenSessionResponseSchema,
} from "@kafeel/shared";
import { colors, fonts, spacing, type } from "@kafeel/ui";
import { router, useLocalSearchParams } from "expo-router";
import { type RemoteTrack, Room, RoomEvent, Track, type VideoTrack } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ScreenView } from "../../../components/screen-view";
import { Button, EmptyState, Loading, Screen } from "../../../components/ui";
import { ApiError, api, apiVoid } from "../../../lib/api";
import { format, t } from "../../../lib/i18n";
import { ensureLiveKit } from "../../../lib/livekit";
import { listen } from "../../../lib/realtime";
import { useHoldUpdates } from "../../../lib/updates";

/**
 * Sponsor asks to see the worker's screen and watches it once she accepts.
 * Leaving this page ends the session, so she is never sharing to nobody.
 */
function endQuietly(id: string) {
  return apiVoid(`/v1/screen/sessions/${id}/end`, { method: "POST" }).catch(() => undefined);
}

export default function SponsorScreenShare() {
  const { workerId } = useLocalSearchParams<{ workerId: string }>();
  const [session, setSession] = useState<ScreenSession | null>(null);
  const [failed, setFailed] = useState<"unavailable" | "error" | null>(null);
  const [track, setTrack] = useState<VideoTrack | null>(null);
  const sessionRef = useRef<ScreenSession | null>(null);
  sessionRef.current = session;
  useHoldUpdates(session?.status === "requested" || session?.status === "active");

  // Ask once, then follow the session over the socket (and by polling as a fallback).
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await api(
          `/v1/screen/workers/${workerId}/sessions`,
          screenSessionResponseSchema,
          {
            method: "POST",
          },
        );
        if (alive) setSession(res.session);
        // Left before the request was answered: do not leave it open for her to accept.
        else void endQuietly(res.session.id);
      } catch (err) {
        if (alive)
          setFailed(err instanceof ApiError && err.status === 503 ? "unavailable" : "error");
      }
    })();
    // The link ended: the session was deleted with it and the room closed.
    const markEnded = () =>
      setSession((s) =>
        s && (s.status === "requested" || s.status === "active")
          ? { ...s, status: "ended", endedAt: new Date().toISOString() }
          : s,
      );
    const off = listen({
      screen: (s) => {
        if (s.id === sessionRef.current?.id) setSession(s);
      },
      linkEnded: markEnded,
    });
    const poll = setInterval(async () => {
      const current = sessionRef.current;
      if (!current || (current.status !== "requested" && current.status !== "active")) return;
      try {
        const res = await api(`/v1/screen/sessions/${current.id}`, screenSessionResponseSchema);
        if (alive) setSession(res.session);
      } catch (err) {
        // 404: the session no longer exists (link ended). Anything else: next tick retries.
        if (alive && err instanceof ApiError && err.status === 404) markEnded();
      }
    }, 4000);
    return () => {
      alive = false;
      off();
      clearInterval(poll);
      const s = sessionRef.current;
      if (s && (s.status === "requested" || s.status === "active")) void endQuietly(s.id);
    };
  }, [workerId]);

  // Watch while the session is active. A failed join is retried (`attempt`)
  // until it works or the session stops being active.
  const activeId = session?.status === "active" ? session.id : null;
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is the retry trigger, not read inside
  useEffect(() => {
    if (!activeId) return;
    let room: Room | null = null;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    void (async () => {
      try {
        const join = await api(`/v1/screen/sessions/${activeId}/watch`, screenJoinResponseSchema);
        if (!alive) return;
        ensureLiveKit();
        room = new Room({ adaptiveStream: false });
        const show = (t: RemoteTrack) => {
          if (t.source === Track.Source.ScreenShare && t.kind === Track.Kind.Video) {
            setTrack(t as VideoTrack);
          }
        };
        room.on(RoomEvent.TrackSubscribed, show);
        room.on(RoomEvent.TrackUnsubscribed, (t) => {
          if (t.source === Track.Source.ScreenShare) setTrack(null);
        });
        // Gave up reconnecting (or the room closed): join again while still active.
        room.on(RoomEvent.Disconnected, () => {
          setTrack(null);
          if (alive) retry = setTimeout(() => setAttempt((n) => n + 1), 3000);
        });
        await room.connect(join.url, join.token);
        for (const p of room.remoteParticipants.values()) {
          for (const pub of p.trackPublications.values()) if (pub.track) show(pub.track);
        }
      } catch {
        void room?.disconnect();
        if (alive) retry = setTimeout(() => setAttempt((n) => n + 1), 3000);
      }
    })();
    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
      setTrack(null);
      void room?.disconnect();
    };
  }, [activeId, attempt]);

  async function end() {
    const s = session;
    if (!s) return router.back();
    try {
      const res = await api(`/v1/screen/sessions/${s.id}/end`, screenSessionResponseSchema, {
        method: "POST",
      });
      setSession(res.session);
    } catch {
      router.back();
    }
  }

  if (failed) {
    return (
      <Screen>
        <EmptyState
          icon="screen"
          title={failed === "unavailable" ? t.screen.unavailable : t.common.error}
          action={<Button label={t.common.back} kind="secondary" onPress={() => router.back()} />}
        />
      </Screen>
    );
  }
  if (!session) return <Loading />;

  const name = session.workerName;
  if (session.status === "active") {
    return (
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        {track ? (
          <ScreenView track={track} />
        ) : (
          <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
            <Text style={styles.waiting}>{t.screen.noVideo}</Text>
          </View>
        )}
        <View style={{ padding: spacing.md, backgroundColor: colors.background }}>
          <Button icon="stop" label={t.screen.stop} kind="danger" onPress={() => void end()} />
        </View>
      </View>
    );
  }

  const message =
    session.status === "requested"
      ? format(t.screen.waiting, { name })
      : session.status === "declined"
        ? format(t.screen.declined, { name })
        : session.status === "expired"
          ? t.screen.expired
          : t.screen.ended;
  return (
    <Screen>
      <EmptyState
        icon="screen"
        title={message}
        action={
          session.status === "requested" ? (
            <Button label={t.screen.cancel} kind="secondary" onPress={() => void end()} />
          ) : (
            <Button label={t.common.back} kind="secondary" onPress={() => router.back()} />
          )
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  // On the black page behind the video.
  waiting: {
    fontFamily: fonts.medium,
    fontSize: type.body,
    color: colors.primaryText,
    textAlign: "center",
  },
});
