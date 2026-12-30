import type { Env } from "../env";

export type TranslationProvider = "azure" | "google";

/** Translates texts from one app language to another. Throws on failure. */
export interface Translator {
  translate(
    texts: string[],
    from: string,
    to: string,
  ): Promise<{ texts: string[]; provider: TranslationProvider }>;
  /** The app language Google takes the text for; null for any other one or without a Google key. */
  detect(text: string): Promise<string | null>;
}

/**
 * App language → provider language codes. Azure Translator has no Oromo or
 * Twi, so any pair that involves them goes to Google Cloud Translation, which
 * has all eight (decision 2026-12-09).
 */
const AZURE: Record<string, string> = {
  ar: "ar",
  en: "en",
  am: "am",
  ti: "ti",
  lg: "lug",
  rn: "run",
};
const GOOGLE: Record<string, string> = {
  ar: "ar",
  en: "en",
  am: "am",
  ti: "ti",
  lg: "lg",
  rn: "rn",
  om: "om",
  ak: "ak",
};

/**
 * Detected code → app language. Google often takes Kirundi for Kinyarwanda, its
 * near twin, which the app does not have; "ar-Latn" is Arabic in Latin letters.
 */
const DETECTED: Record<string, string> = {
  ...Object.fromEntries(Object.entries(GOOGLE).map(([lang, code]) => [code, lang])),
  rw: "rn",
  "ar-Latn": "ar",
};
/** Enough to tell the language; detection is billed by the character like translation. */
const DETECT_CHARS = 200;

type Fetch = typeof fetch;

export function createTranslator(
  env: Partial<
    Pick<Env, "AZURE_TRANSLATOR_KEY" | "AZURE_TRANSLATOR_REGION" | "GOOGLE_TRANSLATE_API_KEY">
  >,
  fetchFn: Fetch = fetch,
): Translator | null {
  const azureKey = env.AZURE_TRANSLATOR_KEY;
  const googleKey = env.GOOGLE_TRANSLATE_API_KEY;
  if (!azureKey && !googleKey) return null;

  async function azure(texts: string[], from: string, to: string) {
    const url = new URL("https://api.cognitive.microsofttranslator.com/translate");
    url.searchParams.set("api-version", "3.0");
    url.searchParams.set("from", AZURE[from] as string);
    url.searchParams.set("to", AZURE[to] as string);
    const res = await fetchFn(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Ocp-Apim-Subscription-Key": azureKey as string,
        ...(env.AZURE_TRANSLATOR_REGION
          ? { "Ocp-Apim-Subscription-Region": env.AZURE_TRANSLATOR_REGION }
          : {}),
      },
      body: JSON.stringify(texts.map((text) => ({ text }))),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`azure translator ${res.status}`);
    const data = (await res.json()) as { translations: { text: string }[] }[];
    return data.map((d) => d.translations[0]?.text ?? "");
  }

  async function google(texts: string[], from: string, to: string) {
    const url = new URL("https://translation.googleapis.com/language/translate/v2");
    url.searchParams.set("key", googleKey as string);
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: texts, source: GOOGLE[from], target: GOOGLE[to], format: "text" }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`google translate ${res.status}`);
    const data = (await res.json()) as { data: { translations: { translatedText: string }[] } };
    return data.data.translations.map((t) => t.translatedText);
  }

  return {
    async translate(texts, from, to) {
      const azureCan = !!azureKey && from in AZURE && to in AZURE;
      const googleCan = !!googleKey && from in GOOGLE && to in GOOGLE;
      const provider = azureCan ? "azure" : googleCan ? "google" : null;
      if (!provider) throw new Error(`no translator for ${from}->${to}`);
      const call = provider === "azure" ? azure : google;
      const out: string[] = [];
      for (const batch of batches(texts)) out.push(...(await call(batch, from, to)));
      return { texts: out, provider };
    },
    async detect(text) {
      if (!googleKey) return null;
      const url = new URL("https://translation.googleapis.com/language/translate/v2/detect");
      url.searchParams.set("key", googleKey);
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: [[...text].slice(0, DETECT_CHARS).join("")] }),
        // The sender is waiting, and there is a good guess without it.
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) throw new Error(`google detect ${res.status}`);
      const data = (await res.json()) as { data: { detections: { language: string }[][] } };
      return DETECTED[data.data.detections[0]?.[0]?.language ?? ""] ?? null;
    },
  };
}

/**
 * Request size limits: Azure takes 50,000 characters and 1,000 texts per call,
 * Google about 30,000 code points and 128 texts. Batches stay well under both.
 */
export const MAX_BATCH_CHARS = 10_000;
export const MAX_BATCH_TEXTS = 50;

export function batches(texts: string[]): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const text of texts) {
    if (
      current.length &&
      (size + text.length > MAX_BATCH_CHARS || current.length >= MAX_BATCH_TEXTS)
    ) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(text);
    size += text.length;
  }
  if (current.length) out.push(current);
  return out;
}
