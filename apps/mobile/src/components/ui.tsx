import { colors, fonts, radius, spacing } from "@kafeel/ui";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { rtl, t } from "../lib/i18n";

/** Page wrapper: safe area, padding and the reading direction of the current language. */
export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const body = scroll ? (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, { flex: 1 }]}>{children}</View>
  );
  return (
    <SafeAreaView
      style={[styles.screen, { direction: rtl ? "rtl" : "ltr" }]}
      edges={["bottom", "left", "right"]}
    >
      {body}
    </SafeAreaView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Body({ children, bold }: { children: ReactNode; bold?: boolean }) {
  return <Text style={[styles.body, bold && { fontFamily: fonts.semibold }]}>{children}</Text>;
}

export function Card({ children, onPress }: { children: ReactNode; onPress?: () => void }) {
  if (!onPress) return <View style={styles.card}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}
    >
      {children}
    </Pressable>
  );
}

export function Button({
  label,
  onPress,
  kind = "primary",
  busy,
  disabled,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "danger";
  busy?: boolean;
  disabled?: boolean;
}) {
  const bg =
    kind === "primary" ? colors.primary : kind === "danger" ? colors.danger : colors.surface;
  const fg = kind === "secondary" ? colors.text : colors.primaryText;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...props}
        style={[styles.input, error ? { borderColor: colors.danger } : null]}
        placeholderTextColor={colors.textMuted}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        selected && { backgroundColor: colors.primary, borderColor: colors.primary },
      ]}
    >
      <Text
        style={{ fontFamily: fonts.regular, color: selected ? colors.primaryText : colors.text }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Badge({
  label,
  tone,
}: {
  label: string;
  tone: "ok" | "warn" | "muted" | "danger";
}) {
  const bg = { ok: "#DCFCE7", warn: "#FEF3C7", muted: colors.surface, danger: "#FEE2E2" }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function ErrorView({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={[styles.center, { gap: spacing.md }]}>
      <Text style={styles.muted}>{t.common.error}</Text>
      <Button label={t.common.retry} kind="secondary" onPress={onRetry} />
    </View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

/** Chips or small buttons that wrap onto the next line on narrow screens. */
export function Wrap({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;
}

// `direction` flips layout but not text alignment, so align text to the start explicitly.
export const start = rtl ? "right" : "left";

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, gap: spacing.md },
  title: { fontSize: 22, fontFamily: fonts.bold, color: colors.text, textAlign: start },
  muted: { fontFamily: fonts.regular, color: colors.textMuted, textAlign: start },
  body: { fontFamily: fonts.regular, color: colors.text, fontSize: 16, textAlign: start },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontSize: 16, fontFamily: fonts.semibold },
  label: { fontFamily: fonts.semibold, color: colors.text, textAlign: start },
  input: {
    borderWidth: 1,
    borderColor: "#D4D4D8",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    minHeight: 44,
    fontSize: 16,
    fontFamily: fonts.regular,
    color: colors.text,
    textAlign: start,
  },
  error: { fontFamily: fonts.regular, color: colors.danger, textAlign: start },
  chip: {
    borderWidth: 1,
    borderColor: "#D4D4D8",
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  badge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 12, fontFamily: fonts.semibold, color: colors.text },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
});
