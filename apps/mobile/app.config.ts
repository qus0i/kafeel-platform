import type { ConfigContext, ExpoConfig } from "expo/config";
import { AndroidConfig, type ConfigPlugin, withAndroidManifest } from "expo/config-plugins";

/**
 * One codebase, three apps. APP_VARIANT is set at build time (eas.json) or
 * when starting the dev server (pnpm start:sponsor / start:worker / start:admin).
 * Final app name: Kafeel (كفيل). Bundle IDs and Android package names are
 * permanent once an app is uploaded to a store; the Android ones are also
 * registered in Firebase (push).
 */
type Variant = "sponsor" | "worker" | "admin";

const VARIANTS: Record<Variant, { name: string; id: string; scheme: string }> = {
  sponsor: { name: "Kafeel", id: "com.kafeel.sponsor", scheme: "kafeel-sponsor" },
  worker: { name: "Kafeel Worker", id: "com.kafeel.worker", scheme: "kafeel-worker" },
  admin: { name: "Kafeel Admin", id: "com.kafeel.admin", scheme: "kafeel-admin" },
};

/**
 * Each variant is its own Expo project (one slug each). Fill these after
 * `eas init` for each variant (see docs/test-builds.md); they are not secret.
 */
const EAS_PROJECT_IDS: Record<Variant, string> = {
  sponsor: "3c3fbdfc-50c6-49d7-8c5b-b7d45d0e10a6",
  worker: "5a09add5-478c-4d45-a86a-be7d0ef7f8a2",
  admin: "605b4a77-619a-4d5a-8550-b8fa49bf1f9e",
};

const LOCATION_PERMISSIONS = [
  "android.permission.ACCESS_COARSE_LOCATION",
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.ACCESS_BACKGROUND_LOCATION",
  "android.permission.FOREGROUND_SERVICE_LOCATION",
];

// @livekit/react-native's manifest asks for these for calls; screen sharing
// sends video only and the sponsor only watches, so no app may use them.
const CALL_PERMISSIONS = [
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.BLUETOOTH",
  "android.permission.BLUETOOTH_ADMIN",
];

/**
 * Google Play / Play Protect "Stalkerware" policy: an app that sends one
 * person's location (or screen) to another person must declare itself as a
 * monitoring tool. The worker is the sponsor's employee, so the category is
 * enterprise_management. The other rules of that policy are met in the app:
 * consent first, a persistent notification while location sharing is on, its
 * own icon, and the monitoring stated in the description.
 */
const withMonitoringToolFlag: ConfigPlugin = (config) =>
  withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      app,
      "android.content.isMonitoringTool",
      "enterprise_management",
    );
    return c;
  });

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
  const projectId = process.env.EAS_PROJECT_ID || EAS_PROJECT_IDS[variant];

  const expo: ExpoConfig = {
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
        backgroundColor: "#0F5B52",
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
      // expo-location is linked on Android for every variant; only the worker app may ask for
      // location. Camera stays only in the sponsor app (receipt photos).
      blockedPermissions: [
        ...CALL_PERMISSIONS,
        // Added by Expo's template for the dev menu overlay; no app draws over
        // other apps, and Play reviews this special permission.
        "android.permission.SYSTEM_ALERT_WINDOW",
        ...(variant === "worker" ? [] : LOCATION_PERMISSIONS),
        ...(variant === "sponsor" ? [] : ["android.permission.CAMERA"]),
      ],
      // Screen sharing (worker app): Android's foreground service for screen capture.
      ...(variant === "worker"
        ? {
            permissions: [
              "android.permission.FOREGROUND_SERVICE",
              "android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION",
            ],
          }
        : {}),
    },
    web: {
      favicon: "./assets/favicon.png",
    },
    plugins: [
      "expo-router",
      "expo-localization",
      "expo-secure-store",
      // Brand splash: the Kafeel mark on the warm background (assets from scripts/make-icons.cjs).
      [
        "expo-splash-screen",
        { image: "./assets/splash-icon.png", imageWidth: 120, backgroundColor: "#F7F5F0" },
      ],
      // Map of the worker's last location (sponsor app, OpenFreeMap tiles). The
      // module is autolinked into every build, so its native setup runs for all.
      "@maplibre/maplibre-react-native",
      ...(variant === "admin"
        ? []
        : [
            ["expo-notifications", { color: "#0F5B52" }] as [string, Record<string, unknown>],
            // Live screen sharing: the worker publishes (with LiveKit's screen-capture
            // foreground service), the sponsor watches.
            [
              "@livekit/react-native-expo-plugin",
              { android: { enableScreenShareService: variant === "worker" } },
            ] as [string, Record<string, unknown>],
          ]),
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
      // Needed for EAS builds and push tokens.
      ...(projectId ? { eas: { projectId } } : {}),
      supportsRTL: true,
    },
  };
  return variant === "worker" ? withMonitoringToolFlag(expo) : expo;
};
