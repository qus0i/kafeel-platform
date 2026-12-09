import { VideoView } from "@livekit/react-native";
import type { VideoTrack } from "livekit-client";

/** The worker's shared screen, scaled to fit. */
export function ScreenView({ track }: { track: VideoTrack }) {
  return <VideoView videoTrack={track} objectFit="contain" style={{ flex: 1 }} />;
}
