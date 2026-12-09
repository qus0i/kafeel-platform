import type { Env } from "../env";

export type TranslationProvider = "azure" | "google";

/** Translates texts from one app language to another. Throws on failure. */
export interface Translator {
  translate(
    texts: string[],
    from: string,
    to: string,
  ): Promise<{ texts: string[]; provider: TranslationProvider }>;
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
      if (azureCan) return { texts: await azure(texts, from, to), provider: "azure" };
      if (googleCan) return { texts: await google(texts, from, to), provider: "google" };
      throw new Error(`no translator for ${from}->${to}`);
    },
  };
}
