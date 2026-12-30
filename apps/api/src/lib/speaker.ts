import type { Env } from "../env";

/** Reads a text aloud in one of the app's languages. */
export interface Speaker {
  /** Whether there is a voice for this app language. The app hides the button without one. */
  speaks(lang: string): boolean;
  /** Returns the recording as base64 with its MIME type. Throws on failure. */
  speak(text: string): Promise<{ audio: string; mime: string }>;
}

/**
 * App languages Gemini 3.8 Flash TTS has a voice for (Google's list, checked
 * 2026-12-30). Missing: Oromo ("om") and Kirundi ("rn"). Azure Speech and the
 * voices built into Android have fewer of ours, and the cheaper Flash-Lite has
 * no Tigrinya. The model finds the language from the text itself.
 */
const LANGUAGES = new Set(["ar", "en", "am", "ti", "lg", "ak"]);
const MODEL = "gemini-3.8-flash-tts";
const VOICE = "Sulafat";

export function createSpeaker(
  env: Partial<Pick<Env, "GEMINI_API_KEY">>,
  fetchFn: typeof fetch = fetch,
): Speaker | null {
  const key = env.GEMINI_API_KEY;
  if (!key) return null;
  return {
    speaks: (lang) => LANGUAGES.has(lang),
    async speak(text) {
      const res = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          // This model reads `text` word for word: a message cannot instruct it.
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { voice: VOICE } },
            },
          }),
          // The longest message (2,000 characters) is over two minutes of speech.
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (!res.ok) throw new Error(`gemini tts ${res.status}`);
      const data = (await res.json()) as {
        candidates?: {
          content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] };
        }[];
      };
      const clip = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
      // Without a request for another format the answer is a WAV file.
      if (!clip?.data || !clip.mimeType?.startsWith("audio/")) {
        throw new Error("gemini tts returned no audio");
      }
      return { audio: clip.data, mime: clip.mimeType };
    },
  };
}
