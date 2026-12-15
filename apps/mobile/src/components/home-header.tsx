import { colors, fonts, spacing } from "@kafeel/ui";
import { Text, View } from "react-native";
import { t } from "../lib/i18n";
import { LogoMark } from "./logo";
import { IconButton, start } from "./ui";

/** Logo, "Welcome" and the user's name, with the settings button on the other side. */
export function HomeHeader({ name, onSettings }: { name: string; onSettings: () => void }) {
  return (
    <View
      style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm }}
    >
      <LogoMark size={40} />
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontFamily: fonts.regular,
            fontSize: 14,
            color: colors.textMuted,
            textAlign: start,
          }}
        >
          {t.home.welcome}
        </Text>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.bold, fontSize: 22, color: colors.text, textAlign: start }}
        >
          {name}
        </Text>
      </View>
      <IconButton icon="settings" label={t.settings.title} onPress={onSettings} />
    </View>
  );
}
