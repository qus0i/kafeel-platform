import { getMessages, isRtl, resolveLocale } from "@kafeel/i18n";
import { getLocales } from "expo-localization";

// Resolve once so the text and the layout direction always agree
// (an unsupported device language falls back to Arabic, right-to-left).
const locale = resolveLocale(getLocales()[0]?.languageTag ?? "ar");

export const t = getMessages(locale);
export const rtl = isRtl(locale);
