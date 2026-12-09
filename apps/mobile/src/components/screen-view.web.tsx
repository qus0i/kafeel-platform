import type { VideoTrack } from "livekit-client";
import { useEffect, useRef } from "react";

/** The worker's shared screen, scaled to fit (web build, for testing). */
export function ScreenView({ track }: { track: VideoTrack }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      style={{ width: "100%", height: "100%", objectFit: "contain", background: "#000" }}
    />
  );
}
