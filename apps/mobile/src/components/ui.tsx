import { colors, fonts, radius, shadow, spacing, type } from "@kafeel/ui";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { type ReactNode, use, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
import { Icon, type IconName } from "./icon";
import { Logo } from "./logo";

const side = rtl ? "right" : "left";
// Text aligned to where reading starts. Inside a `direction: "rtl"` page the phone
// swaps "left" and "right" for <Text>, so "right" would land on the left there.
// The web build has no such swap and does not see the page's direction.
export const start = Platform.OS === "web" ? side : "start";
// Android does not swap them for <TextInput>; iOS does.
export const inputStart = Platform.OS === "ios" ? "start" : side;

/**
 * Keeps its content above the keyboard. Needed on Android too: apps there draw
 * edge to edge, so the system no longer shrinks the window for the keyboard.
 */
export function AboveKeyboard({ children }: { children: ReactNode }) {
  // Where the content starts on the screen: 0 without a navigation header.
  const top = use(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={top}>
      {children}
    </KeyboardAvoidingView>
  );
}

/** Page wrapper: safe area, padding and the reading direction of the current language. */
export function Screen({
  children,
  scroll = true,
  top = false,
}: {
  children: ReactNode;
  scroll?: boolean;
  /** Also pad for the status bar (screens without a navigation header). */
  top?: boolean;
}) {
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, { flex: 1 }]}>{children}</View>
  );
  return (
    <SafeAreaView
      style={[styles.screen, { direction: rtl ? "rtl" : "ltr" }]}
      edges={top ? ["top", "bottom", "left", "right"] : ["bottom", "left", "right"]}
    >
      <AboveKeyboard>{body}</AboveKeyboard>
    </SafeAreaView>
  );
}

/**
 * Sign-in, sign-up, join, reset and verify: the logo, a title and a short line
 * on top, then the form on a white card.
 */
export function AuthScreen({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Screen top>
      <View style={styles.authHead}>
        <Logo size={64} />
      </View>
      <View style={{ gap: spacing.xs }}>
        <Text style={[styles.display, { textAlign: "center" }]}>{title}</Text>
        {subtitle ? <Text style={[styles.muted, { textAlign: "center" }]}>{subtitle}</Text> : null}
      </View>
      <View style={[styles.card, { gap: spacing.md, padding: spacing.lg }]}>{children}</View>
      {footer ? <View style={{ gap: spacing.sm }}>{footer}</View> : null}
    </Screen>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

/** A section heading inside a page, with an optional action on the other side. */
export function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <View style={[styles.row, { marginTop: spacing.sm }]}>
      <Text style={styles.heading}>{children}</Text>
      {action}
    </View>
  );
}

export function Muted({ children, center }: { children: ReactNode; center?: boolean }) {
  return <Text style={[styles.muted, center && { textAlign: "center" }]}>{children}</Text>;
}

export function Body({ children, bold }: { children: ReactNode; bold?: boolean }) {
  return <Text style={[styles.body, bold && { fontFamily: fonts.semibold }]}>{children}</Text>;
}

export function Card({
  children,
  onPress,
  tone = "default",
}: {
  children: ReactNode;
  onPress?: () => void;
  tone?: "default" | "brand" | "soft";
}) {
  const toneStyle =
    tone === "brand"
      ? { backgroundColor: colors.primary, borderColor: colors.primary }
      : tone === "soft"
        ? { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft, ...noShadow }
        : null;
  if (!onPress) return <View style={[styles.card, toneStyle]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, toneStyle, pressed && { opacity: 0.85 }]}
    >
      {children}
    </Pressable>
  );
}

type ButtonKind = "primary" | "secondary" | "ghost" | "dangerGhost" | "danger" | "dangerSoft";

const BUTTON_COLORS: Record<ButtonKind, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: colors.primaryText, border: colors.primary },
  secondary: { bg: colors.surface, fg: colors.text, border: colors.border },
  ghost: { bg: "transparent", fg: colors.primary, border: "transparent" },
  dangerGhost: { bg: "transparent", fg: colors.danger, border: "transparent" },
  danger: { bg: colors.danger, fg: colors.primaryText, border: colors.danger },
  dangerSoft: { bg: colors.dangerSoft, fg: colors.danger, border: colors.dangerSoft },
};

export function Button({
  label,
  onPress,
  kind = "primary",
  icon,
  busy,
  disabled,
  grow,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  /** Share a row with other buttons equally. */
  grow?: boolean;
}) {
  const c = BUTTON_COLORS[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        (kind === "ghost" || kind === "dangerGhost") && { minHeight: 44 },
        grow && { flex: 1 },
        {
          backgroundColor: pressed && kind === "primary" ? colors.primaryPressed : c.bg,
          borderColor: c.border,
          opacity: disabled ? 0.45 : pressed && kind !== "primary" ? 0.75 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={c.fg} />
      ) : (
        <View style={styles.buttonInner}>
          {icon ? <Icon name={icon} color={c.fg} size={20} /> : null}
          <Text style={[styles.buttonText, { color: c.fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Round icon-only button, e.g. settings in a page header. */
export function IconButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && { opacity: 0.7 }]}
    >
      <Icon name={icon} size={20} />
    </Pressable>
  );
}

export function Field({
  label,
  error,
  hint,
  icon,
  ...props
}: TextInputProps & {
  label: string;
  error?: string | null;
  /** Shown under the box: for hints too long to fit inside it as a placeholder. */
  hint?: string;
  icon?: IconName;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputBox,
          focused && { borderColor: colors.primary, backgroundColor: colors.surface },
          error ? { borderColor: colors.danger } : null,
        ]}
      >
        {icon ? (
          <View>
            <Icon name={icon} size={20} color={colors.textMuted} />
          </View>
        ) : null}
        <TextInput
          {...props}
          // Password and email boxes run left to right even in Arabic, which
          // put the number of "8 characters" at the wrong end of the hint.
          placeholder={
            rtl && props.placeholder ? `\u2067${props.placeholder}\u2069` : props.placeholder
          }
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={styles.input}
          placeholderTextColor={colors.textMuted}
        />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {hint && !error ? <Text style={styles.muted}>{hint}</Text> : null}
    </View>
  );
}

/** A form-level message (wrong password, offline…) in a soft coloured box. */
export function FormMessage({
  children,
  tone = "danger",
}: {
  children: ReactNode;
  tone?: "danger" | "ok";
}) {
  return (
    <Notice tone={tone === "danger" ? "danger" : "ok"} icon={tone === "danger" ? "info" : "check"}>
      {children}
    </Notice>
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
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        selected && { backgroundColor: colors.primary, borderColor: colors.primary },
      ]}
    >
      <Text
        style={{
          fontFamily: fonts.medium,
          fontSize: type.small,
          color: selected ? colors.primaryText : colors.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const TONES = {
  ok: { bg: colors.successSoft, fg: colors.success },
  warn: { bg: colors.warningSoft, fg: colors.warning },
  muted: { bg: colors.surfaceMuted, fg: colors.textMuted },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  brand: { bg: colors.primarySoft, fg: colors.primary },
} as const;
type Tone = keyof typeof TONES;

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const c = TONES[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]}>
      <View style={[styles.badgeDot, { backgroundColor: c.fg }]} />
      <Text style={[styles.badgeText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

/** A coloured strip with an icon: "your location is shared", errors, tips. */
export function Notice({
  children,
  tone = "brand",
  icon = "info",
}: {
  children: ReactNode;
  tone?: Tone;
  icon?: IconName;
}) {
  const c = TONES[tone];
  return (
    <View style={[styles.notice, { backgroundColor: c.bg }]}>
      <Icon name={icon} size={20} color={c.fg} />
      <Text style={[styles.noticeText, { color: c.fg }]}>{children}</Text>
    </View>
  );
}

/** A round initial for a person's name. */
export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  const initial = name.trim().charAt(0).toUpperCase() || "؟";
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.primarySoft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.42, color: colors.primary }}>
        {initial}
      </Text>
    </View>
  );
}

/** An icon in a soft rounded square. */
export function IconTile({
  icon,
  tone = "brand",
  size = 44,
}: {
  icon: IconName;
  tone?: Tone;
  size?: number;
}) {
  const c = TONES[tone];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.32,
        backgroundColor: c.bg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={icon} size={size * 0.5} color={c.fg} />
    </View>
  );
}

/**
 * One tappable row: a leading icon or avatar, a title and a line under it,
 * and a chevron (or anything in `trailing`). Use inside `ListGroup` or alone.
 */
export function ListItem({
  title,
  subtitle,
  icon,
  tone,
  leading,
  trailing,
  onPress,
  danger,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  tone?: Tone;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  danger?: boolean;
}) {
  const content = (
    <>
      {leading ??
        (icon ? <IconTile icon={icon} tone={danger ? "danger" : tone} size={40} /> : null)}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={[styles.itemTitle, danger && { color: colors.danger }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={2} style={styles.itemSub}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing !== undefined ? (
        trailing
      ) : onPress ? (
        <Icon name="chevron" size={18} color={colors.textMuted} />
      ) : null}
    </>
  );
  if (!onPress) return <View style={styles.item}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.background }]}
    >
      {content}
    </Pressable>
  );
}

/** White rounded group of `ListItem`s with thin separators. */
export function ListGroup({ children }: { children: ReactNode }) {
  const items = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  return (
    <View style={[styles.card, { padding: 0, gap: 0, overflow: "hidden" }]}>
      {items.map((child, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static list of children
        <View key={i}>
          {i > 0 ? <View style={styles.separator} /> : null}
          {child}
        </View>
      ))}
    </View>
  );
}

/** Square shortcut with an icon and a short label (home screen actions). */
export function ActionTile({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}
    >
      <IconTile icon={icon} size={52} />
      <Text numberOfLines={2} style={styles.tileText}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Centered empty state: icon, a line of text and an optional action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <View
      style={[styles.card, { alignItems: "center", paddingVertical: spacing.xl, gap: spacing.sm }]}
    >
      <IconTile icon={icon} size={60} />
      <Text style={[styles.heading, { textAlign: "center" }]}>{title}</Text>
      {body ? <Muted center>{body}</Muted> : null}
      {action ? (
        <View style={{ alignSelf: "stretch", marginTop: spacing.sm }}>{action}</View>
      ) : null}
    </View>
  );
}

/** "Label ……… value" line inside a card. */
export function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={[styles.body, { fontFamily: fonts.medium, flexShrink: 1 }]}>{value}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={[styles.center, { backgroundColor: colors.background }]}>
      <ActivityIndicator color={colors.primary} size="large" />
    </View>
  );
}

export function ErrorView({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={[styles.center, { gap: spacing.md, backgroundColor: colors.background }]}>
      <IconTile icon="info" tone="warn" size={60} />
      <Text style={[styles.muted, { textAlign: "center" }]}>{t.common.error}</Text>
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

const noShadow = { shadowOpacity: 0, elevation: 0 };

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md + 4, gap: spacing.md, paddingBottom: spacing.xl * 1.5 },
  authHead: { alignItems: "center", paddingTop: spacing.xl, paddingBottom: spacing.sm },
  display: { fontSize: type.display, fontFamily: fonts.bold, color: colors.text },
  title: { fontSize: type.title, fontFamily: fonts.bold, color: colors.text, textAlign: start },
  heading: {
    fontSize: type.heading,
    fontFamily: fonts.bold,
    color: colors.text,
    textAlign: start,
  },
  muted: {
    fontFamily: fonts.regular,
    fontSize: type.small,
    lineHeight: 22,
    color: colors.textMuted,
    textAlign: start,
  },
  body: {
    fontFamily: fonts.regular,
    color: colors.text,
    fontSize: type.body,
    lineHeight: 26,
    textAlign: start,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    ...shadow,
  },
  button: {
    minHeight: 54,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonInner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, maxWidth: "100%" },
  buttonText: {
    fontSize: type.body,
    fontFamily: fonts.semibold,
    flexShrink: 1,
    textAlign: "center",
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontFamily: fonts.medium, fontSize: type.small, color: colors.text, textAlign: start },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 54,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    fontSize: type.body,
    fontFamily: fonts.regular,
    color: colors.text,
    textAlign: inputStart,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: type.small,
    color: colors.danger,
    textAlign: start,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: type.tiny, fontFamily: fonts.semibold },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  noticeText: { flex: 1, fontFamily: fonts.medium, fontSize: type.small, textAlign: start },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  itemTitle: {
    fontFamily: fonts.semibold,
    fontSize: type.body,
    color: colors.text,
    textAlign: start,
  },
  itemSub: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, textAlign: start },
  separator: { height: 1, backgroundColor: colors.border, marginHorizontal: spacing.md },
  tile: { flex: 1, alignItems: "center", gap: 6, paddingVertical: spacing.xs },
  tileText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.text,
    textAlign: "center",
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
});
