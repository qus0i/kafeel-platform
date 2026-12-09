import { ar } from "./locales/ar";
import { en } from "./locales/en";
import type { Messages } from "./types";

export type { Messages } from "./types";

/**
 * The app supports nine languages. Arabic and English are here now;
 * the other seven are added once the list is confirmed.
 */
export const messages = { ar, en } satisfies Record<string, Messages>;

export type Locale = keyof typeof messages;

export const LOCALES = Object.keys(messages) as Locale[];

/** Each language's name in itself, for the language picker. */
export const LOCALE_NAMES: Record<Locale, string> = { ar: "العربية", en: "English" };

export const DEFAULT_LOCALE: Locale = "ar";

const RTL_LOCALES = new Set<string>(["ar", "ur", "fa", "he"]);

export function isRtl(locale: string): boolean {
  return RTL_LOCALES.has(locale.split("-")[0] ?? locale);
}

/** Maps a device locale such as "en-US" to a supported locale, falling back to Arabic. */
export function resolveLocale(locale: string): Locale {
  const base = locale.split("-")[0] ?? locale;
  return base in messages ? (base as Locale) : DEFAULT_LOCALE;
}

export function getMessages(locale: string): Messages {
  return messages[resolveLocale(locale)];
}

/** Fills `{name}` placeholders: format("Ends {date}", { date: "1/2" }). */
export function format(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));
}
