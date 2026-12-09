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

const LOCATION_PERMISSIONS = [
  "android.permission.ACCESS_COARSE_LOCATION",
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.ACCESS_BACKGROUND_LOCATION",
  "android.permission.FOREGROUND_SERVICE_LOCATION",
];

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
      // Sign in with Apple (sponsor app only; Apple requires it next to Google).
      usesAppleSignIn: variant === "sponsor",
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
      // Firebase client config for push (FCM). One google-services.json from a
      // Firebase project holding both Android apps (sponsor + worker package
      // names) covers both variants. On EAS it is a "file" environment variable
      // named GOOGLE_SERVICES_JSON; it is never committed.
      ...(variant !== "admin" && process.env.GOOGLE_SERVICES_JSON
        ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
        : {}),
      // expo-location is linked on Android for every variant; only the worker app may ask for location.
      ...(variant === "worker" ? {} : { blockedPermissions: LOCATION_PERMISSIONS }),
    },
    web: {
      favicon: "./assets/favicon.png",
    },
    plugins: [
      "expo-router",
      "expo-localization",
      "expo-secure-store",
      // Map of the worker's last location (sponsor app, OpenFreeMap tiles). The
      // module is autolinked into every build, so its native setup runs for all.
      "@maplibre/maplibre-react-native",
      ...(variant === "admin"
        ? []
        : [["expo-notifications", { color: "#0F766E" }] as [string, Record<string, unknown>]]),
      // Worker-only native modules stay behind `variant === "worker"` so the
      // sponsor and admin apps stay clean for store review. The worker app ships
      // for Android only (APK), and iOS builds do not link expo-location at all
      // (see "expo.autolinking" in package.json).
      ...(variant === "sponsor"
        ? [
            [
              "expo-image-picker",
              {
                photosPermission: "Choose a photo of a salary receipt.",
                cameraPermission: "Take a photo of a salary receipt.",
                microphonePermission: false,
              },
            ] as [string, Record<string, unknown>],
          ]
        : []),
      ...(variant === "worker"
        ? [
            [
              "expo-location",
              {
                isAndroidBackgroundLocationEnabled: true,
                isAndroidForegroundServiceEnabled: true,
                isAndroidMotionActivityEnabled: false,
              },
            ] as [string, Record<string, unknown>],
          ]
        : []),
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      variant,
      // Needed for push tokens. Set EAS_PROJECT_ID once the Expo project exists (`eas init`).
      ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
      supportsRTL: true,
    },
  };
};
