import { colors, fonts } from "@kafeel/ui";
import { Linking, StyleSheet, Text, View } from "react-native";
import { API_URL } from "../lib/api";
import { locale, t } from "../lib/i18n";
import { Muted } from "./ui";

/** Opens the privacy policy or terms on the API (Arabic, or English for other languages). */
export function openLegal(page: "privacy" | "terms") {
  void Linking.openURL(`${API_URL}/legal/${page}${locale === "ar" ? "" : "?lang=en"}`);
}

/**
 * Shown above "Create account": creating an account means agreeing to the
 * terms, which have zero tolerance for abusive messages (Apple 1.2 for apps
 * with chat; Google Play's user-generated content policy).
 */
export function TermsNotice() {
  return (
    <View style={{ gap: 4 }}>
      <Muted>{t.signUp.agree}</Muted>
      <View style={styles.links}>
        {(["terms", "privacy"] as const).map((page) => (
          <Text
            key={page}
            accessibilityRole="link"
            style={styles.link}
            onPress={() => openLegal(page)}
          >
            {t.settings[page]}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  links: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  link: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: "underline",
  },
});
