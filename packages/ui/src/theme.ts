/**
 * Kafeel design tokens. Screens read colours, sizes and fonts from here and
 * never hard-code them, so a brand change is a change to this file only.
 *
 * Palette "emerald & sand": deep emerald for actions and the brand, a warm
 * off-white background, white cards and a sand/gold accent used sparingly
 * (status dots, the logo dot, highlights).
 */
export const colors = {
  primary: "#0F5B52",
  primaryPressed: "#0B4740",
  primaryText: "#FFFFFF",
  primarySoft: "#E2EFEB",
  accent: "#C9A15B",
  accentSoft: "#F6EEDF",
  background: "#F7F5F0",
  surface: "#FFFFFF",
  surfaceMuted: "#EFECE5",
  border: "#E7E3DA",
  text: "#13221F",
  textMuted: "#6B7774",
  danger: "#C2412D",
  dangerSoft: "#FBE9E5",
  success: "#1F8A5B",
  successSoft: "#E1F3EA",
  warning: "#B7791F",
  warningSoft: "#FBF0DC",
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const radius = { sm: 10, md: 16, lg: 22, pill: 999 } as const;

export const type = {
  display: 28,
  title: 22,
  heading: 18,
  body: 16,
  small: 14,
  tiny: 12,
} as const;

/** One soft shadow for cards and floating elements (iOS + Android). */
export const shadow = {
  shadowColor: "#13221F",
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;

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
