import { chatSpeechSchema } from "@kafeel/shared";
import { useAudioPlayer } from "expo-audio";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { showMessage } from "./dialog";
import { t } from "./i18n";

/** Recordings kept while the chat is open, so listening again costs nothing. */
const MAX_CLIPS = 20;

/**
 * Listening to chat messages. The API returns a short recording of the message
 * in the reader's language; one plays at a time, and a second tap stops it.
 * `path` is the messages endpoint of the conversation.
 */
export function useSpeech(path: string) {
  const player = useAudioPlayer(null);
  const clips = useRef(new Map<string, string>());
  const [current, setCurrent] = useState<{ id: string; loading: boolean } | null>(null);
  // Counts taps, so a recording that arrives after another tap (or after the
  // screen closed) does not start playing.
  const tap = useRef(0);

  useEffect(() => {
    const sub = player.addListener("playbackStatusUpdate", (status) => {
      if (status.didJustFinish) setCurrent(null);
      else if (status.error) {
        setCurrent(null);
        showMessage(t.common.error);
      }
    });
    return () => {
      sub.remove();
      tap.current++;
    };
  }, [player]);

  const stop = useCallback(() => {
    tap.current++;
    player.pause();
    setCurrent(null);
  }, [player]);

  async function toggle(id: string) {
    const again = current?.id === id;
    stop();
    if (again) return;
    const mine = tap.current;
    try {
      let clip = clips.current.get(id);
      if (!clip) {
        setCurrent({ id, loading: true });
        const { audio, mime } = await api(`${path}/${id}/speech`, chatSpeechSchema, {
          method: "POST",
          body: {},
        });
        clip = `data:${mime};base64,${audio}`;
        const oldest = clips.current.keys().next().value;
        if (clips.current.size >= MAX_CLIPS && oldest) clips.current.delete(oldest);
        clips.current.set(id, clip);
      }
      if (mine !== tap.current) return;
      player.replace({ uri: clip });
      player.play();
      setCurrent({ id, loading: false });
    } catch {
      if (mine !== tap.current) return;
      setCurrent(null);
      showMessage(t.common.error);
    }
  }

  return { current, toggle, stop };
}
