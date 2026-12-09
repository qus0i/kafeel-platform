import { getMessages, isRtl } from "@kafeel/i18n";
import { getLocales } from "expo-localization";

const deviceLocale = getLocales()[0]?.languageTag ?? "ar";

export const t = getMessages(deviceLocale);
export const rtl = isRtl(deviceLocale);
