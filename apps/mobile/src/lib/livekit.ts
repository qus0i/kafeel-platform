import { registerGlobals } from "@livekit/react-native";

let ready = false;

/** WebRTC for React Native: LiveKit's globals, registered once before the first room. */
export function ensureLiveKit() {
  if (ready) return;
  registerGlobals();
  ready = true;
}
