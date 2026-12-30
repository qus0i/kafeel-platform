import type { SupportedLocale } from "@kafeel/shared";
import type { Translator } from "../../lib/translator";

/** The app's languages by alphabet, the likeliest first. */
const LANGUAGES = {
  arabic: ["ar"],
  ethiopic: ["am", "ti"],
  latin: ["en", "om", "lg", "rn", "ak"],
} as const satisfies Record<string, readonly SupportedLocale[]>;
type Alphabet = keyof typeof LANGUAGES;
const ALPHABETS = Object.keys(LANGUAGES) as Alphabet[];

/**
 * The language a message is written in. Usually the sender's app language, but
 * people also type Arabic in the English app or English in the Arabic one, and
 * the reader must still get their own language.
 *
 * The letters decide first. Google's language detection is asked only when they
 * leave more than one of our languages open, and only an answer among those
 * counts: on short messages it took Luganda for Bengali and Twi for
 * Italian. For the same reason a sender whose app is in Oromo, Luganda,
 * Kirundi or Twi is not checked; their English still translates well as it is
 * (all tested with Google 2026-12-30).
 */
export async function writtenIn(
  text: string,
  appLang: SupportedLocale,
  translator: Pick<Translator, "detect"> | null,
): Promise<SupportedLocale> {
  const count = (letters: RegExp) => text.match(letters)?.length ?? 0;
  const letters: Record<Alphabet, number> = {
    arabic: count(/\p{Script=Arabic}/gu),
    ethiopic: count(/\p{Script=Ethiopic}/gu),
    latin: count(/\p{Script=Latin}/gu),
  };
  const own =
    ALPHABETS.find((a) => (LANGUAGES[a] as readonly string[]).includes(appLang)) ?? "arabic";
  let used = ALPHABETS.reduce((a, b) => (letters[b] > letters[a] ? b : a), own);
  if (!letters[used]) return appLang;
  // Names and brands in Latin letters are common inside Arabic and Amharic text.
  if (used === "latin" && letters[own] > 0) used = own;
  if (used === own && appLang !== "en") return appLang;

  const options: readonly SupportedLocale[] = LANGUAGES[used];
  const likeliest = options[0] ?? appLang;
  if (options.length === 1 || !translator) return likeliest;
  try {
    const found = await translator.detect(text);
    // Arabic typed in Latin letters: it can't be translated, so it stays as written.
    if (found === appLang) return appLang;
    return options.find((lang) => lang === found) ?? likeliest;
  } catch (err) {
    console.error("[chat] language detection failed", err);
    return likeliest;
  }
}
