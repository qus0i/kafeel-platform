import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * One codebase, three apps. APP_VARIANT is set at build time (eas.json) or
 * when starting the dev server (pnpm start:sponsor / start:worker / start:admin).
 * Names and bundle IDs are placeholders until the final app name is chosen.
 */
type Variant = "sponsor" | "worker" | "admin";

const VARIANTS: Record<Variant, { name: string; id: string; scheme: string }> = {
  sponsor: { name: "Kafeel", id: "com.kafeel.sponsor", scheme: "kafeel-sponsor" },
  worker: { name: "Kafeel Worker", id: "com.kafeel.worker", scheme: "kafeel-worker" },
  admin: { name: "Kafeel Admin", id: "com.kafeel.admin", scheme: "kafeel-admin" },
};

function readVariant(): Variant {
  const v = process.env.APP_VARIANT ?? "sponsor";
  if (!(v in VARIANTS)) {
    throw new Error(`APP_VARIANT must be one of ${Object.keys(VARIANTS).join(", ")}; got "${v}"`);
  }
  return v as Variant;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = readVariant();
  const v = VARIANTS[variant];

  return {
    ...config,
    name: v.name,
    slug: `kafeel-${variant}`,
    scheme: v.scheme,
    version: "0.1.0",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "light",
    ios: {
      bundleIdentifier: v.id,
      supportsTablet: false,
    },
    android: {
      package: v.id,
      adaptiveIcon: {
        backgroundColor: "#E6F4FE",
        foregroundImage: "./assets/android-icon-foreground.png",
        backgroundImage: "./assets/android-icon-background.png",
        monochromeImage: "./assets/android-icon-monochrome.png",
      },
      predictiveBackGestureEnabled: false,
    },
    web: {
      favicon: "./assets/favicon.png",
    },
    plugins: [
      "expo-router",
      "expo-localization",
      "expo-secure-store",
      // Worker-only native modules (background location, screen capture) are
      // added here behind `variant === "worker"` so the sponsor app stays clean
      // for store review.
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      variant,
      supportsRTL: true,
    },
  };
};
