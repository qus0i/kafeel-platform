import { colors, fonts } from "@kafeel/ui";
import { Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

/**
 * The Kafeel mark: a doorway arch (home, safety) with a person inside.
 * The app icons in assets/ are drawn from the same path by
 * apps/mobile/scripts/make-icons.cjs, so keep the two in sync.
 */
export function LogoMark({ size = 48, color = colors.primary }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <Path
        d="M24 86V46a26 26 0 0 1 52 0v40"
        stroke={color}
        strokeWidth={9}
        strokeLinecap="round"
      />
      <Circle cx={50} cy={51} r={8} fill={color} />
      <Path d="M36 86a14 14 0 0 1 28 0" stroke={color} strokeWidth={9} strokeLinecap="round" />
    </Svg>
  );
}

/** Mark + "كفيل / KAFEEL" wordmark, stacked (auth screens) or in a row (headers). */
export function Logo({
  size = 56,
  layout = "stacked",
  color = colors.primary,
}: {
  size?: number;
  layout?: "stacked" | "row";
  color?: string;
}) {
  const word = (
    <View style={{ alignItems: layout === "stacked" ? "center" : "flex-start" }}>
      <Text
        style={{
          fontFamily: fonts.bold,
          fontSize: size * 0.62,
          lineHeight: size * 0.8,
          color: colors.text,
        }}
      >
        كفيل
      </Text>
      <Text
        style={{
          fontFamily: fonts.semibold,
          fontSize: Math.max(10, size * 0.18),
          letterSpacing: size * 0.08,
          color: colors.textMuted,
          writingDirection: "ltr",
        }}
      >
        KAFEEL
      </Text>
    </View>
  );
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="Kafeel"
      style={{
        flexDirection: layout === "row" ? "row" : "column",
        alignItems: "center",
        gap: layout === "row" ? 10 : 6,
      }}
    >
      <LogoMark size={size} color={color} />
      {word}
    </View>
  );
}
