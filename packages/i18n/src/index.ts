import { ak } from "./locales/ak";
import { am } from "./locales/am";
import { ar } from "./locales/ar";
import { en } from "./locales/en";
import { lg } from "./locales/lg";
import { om } from "./locales/om";
import { rn } from "./locales/rn";
import { ti } from "./locales/ti";
import type { Messages } from "./types";

export type { Messages } from "./types";

/**
 * Contract annex A-2: nine languages. Eight are chosen (Arabic, English,
 * Amharic, Oromo, Tigrinya, Luganda, Kirundi, Twi); the ninth slot is free.
 * Arabic is the reference; the six African languages are machine translations
 * awaiting the client's review.
 */
export const messages = { ar, en, am, om, ti, lg, rn, ak } satisfies Record<string, Messages>;

export type Locale = keyof typeof messages;

export const LOCALES = Object.keys(messages) as Locale[];

/** Each language's name in itself, for the language picker. */
export const LOCALE_NAMES: Record<Locale, string> = {
  ar: "العربية",
  en: "English",
  am: "አማርኛ",
  om: "Afaan Oromoo",
  ti: "ትግርኛ",
  lg: "Luganda",
  rn: "Ikirundi",
  ak: "Twi",
};

/** The admin app is Arabic and English only (annex A-2). */
export const ADMIN_LOCALES: Locale[] = ["ar", "en"];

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
