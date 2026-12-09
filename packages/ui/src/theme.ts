/**
 * Placeholder palette until the design stage delivers the real one.
 * Screens should read colours from here, never hard-code them.
 */
export const colors = {
  primary: "#0F766E",
  primaryText: "#FFFFFF",
  background: "#FFFFFF",
  surface: "#F4F4F5",
  text: "#18181B",
  textMuted: "#71717A",
  danger: "#DC2626",
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const radius = { sm: 6, md: 12, lg: 20 } as const;

/**
 * IBM Plex Sans Arabic (Arabic + Latin), loaded in apps/mobile/src/app/_layout.tsx.
 * Custom fonts need one family per weight on Android, so use these instead of
 * `fontWeight`. Ethiopic text falls back to the phone's own Ethiopic font.
 */
export const fonts = {
  regular: "IBMPlexSansArabic_400Regular",
  medium: "IBMPlexSansArabic_500Medium",
  semibold: "IBMPlexSansArabic_600SemiBold",
  bold: "IBMPlexSansArabic_700Bold",
} as const;
