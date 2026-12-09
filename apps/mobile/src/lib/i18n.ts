import {
  ADMIN_LOCALES,
  format,
  getMessages,
  isRtl,
  type Locale,
  resolveLocale,
} from "@kafeel/i18n";
import { reloadAppAsync } from "expo";
import { getLocales } from "expo-localization";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { variant } from "./variant";

const STORAGE_KEY = "kafeel-locale";

function readSaved(): string | null {
  try {
    return Platform.OS === "web"
      ? globalThis.localStorage?.getItem(STORAGE_KEY)
      : SecureStore.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

// Resolved once per app start so the text and the layout direction always agree
// (an unsupported language falls back to Arabic, right-to-left). Changing the
// language saves it and restarts the JS app, see setLocale.
const resolved = resolveLocale(readSaved() ?? getLocales()[0]?.languageTag ?? "ar");
// The admin app is Arabic and English only (annex A-2).
export const locale: Locale =
  variant === "admin" && !ADMIN_LOCALES.includes(resolved) ? "ar" : resolved;

export const t = getMessages(locale);
export const rtl = isRtl(locale);
export { format };

const dateFormat = new Intl.DateTimeFormat(locale === "ar" ? "ar-JO-u-nu-latn" : locale, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

/** Saves the chosen language and restarts the app so every screen and the layout direction follow it. */
export async function setLocale(next: Locale) {
  if (Platform.OS === "web") globalThis.localStorage?.setItem(STORAGE_KEY, next);
  else await SecureStore.setItemAsync(STORAGE_KEY, next);
  if (next !== locale) await reloadAppAsync("language changed");
}

const dateTimeFormat = new Intl.DateTimeFormat(locale === "ar" ? "ar-JO-u-nu-latn" : locale, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}

const monthFormat = new Intl.DateTimeFormat(locale === "ar" ? "ar-JO-u-nu-latn" : locale, {
  year: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** "2026-11" → "تشرين الثاني 2026". */
export function formatMonth(month: string): string {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}
