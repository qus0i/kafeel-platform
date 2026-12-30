import type { ConfigContext, ExpoConfig } from "expo/config";
import {
  AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withGradleProperties,
} from "expo/config-plugins";
import { nativeVersion } from "./native-version.json";

/**
 * One codebase, two apps. Admins sign in through the sponsor app. APP_VARIANT is set at build time (eas.json) or
 * when starting the dev server (pnpm start:sponsor / start:worker).
 * Final app name: Kafeel (كفيل). Bundle IDs and Android package names are
 * permanent once an app is uploaded to a store; the Android ones are also
 * registered in Firebase (push).
 */
type Variant = "sponsor" | "worker";

const VARIANTS: Record<Variant, { name: string; id: string; scheme: string }> = {
  sponsor: { name: "Kafeel", id: "com.kafeel.sponsor", scheme: "kafeel-sponsor" },
  worker: { name: "Kafeel Worker", id: "com.kafeel.worker", scheme: "kafeel-worker" },
};

/**
 * Each variant is its own Expo project (one slug each). Fill these after
 * `eas init` for each variant (see docs/test-builds.md); they are not secret.
 */
const EAS_PROJECT_IDS: Record<Variant, string> = {
  sponsor: "3c3fbdfc-50c6-49d7-8c5b-b7d45d0e10a6",
  worker: "5a09add5-478c-4d45-a86a-be7d0ef7f8a2",
};

const LOCATION_PERMISSIONS = [
  "android.permission.ACCESS_COARSE_LOCATION",
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.ACCESS_BACKGROUND_LOCATION",
  "android.permission.FOREGROUND_SERVICE_LOCATION",
];

/**
 * iOS permission texts of the sponsor app (the only iOS app), in English
 * (Info.plist) and Arabic (InfoPlist.strings, through `locales`). App Store
 * Connect refuses a binary whose code can ask for a permission without a text
 * for it (ITMS-90683), even when the app never asks. The map module (MapLibre)
 * contains a location request, and the screen viewer's WebRTC module a
 * microphone request. The sponsor app only shows the worker's last location,
 * which the server sends, and only watches her screen: it asks for the camera
 * and the photos (salary receipts) and nothing else.
 */
const SPONSOR_IOS_TEXTS = {
  en: {
    NSLocationWhenInUseUsageDescription:
      "Kafeel shows your worker's last shared location on a map. It does not use your own location.",
    NSCameraUsageDescription: "Take a photo of a salary receipt.",
    NSPhotoLibraryUsageDescription: "Choose a photo of a salary receipt.",
    NSMicrophoneUsageDescription:
      "Kafeel does not use your microphone. The screen-sharing viewer is built on a calling library that includes it.",
  },
  ar: {
    NSLocationWhenInUseUsageDescription:
      "يعرض كفيل على الخريطة آخر موقع شاركته العاملة، ولا يستخدم موقعك أنت.",
    NSCameraUsageDescription: "لتصوير وصل الراتب.",
    NSPhotoLibraryUsageDescription: "لاختيار صورة وصل الراتب.",
    NSMicrophoneUsageDescription:
      "لا يستخدم كفيل الميكروفون. عارض مشاركة الشاشة مبني على مكتبة اتصالات تتضمّنه.",
  },
} as const;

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

/**
 * The worker app is one APK for every phone, downloaded from a link. x86 and
 * x86_64 are emulator-only and make up about half of it, so leave them out.
 */
const withPhoneCpusOnly: ConfigPlugin = (config) =>
  withGradleProperties(config, (c) => {
    const key = "reactNativeArchitectures";
    c.modResults = [
      ...c.modResults.filter((p) => p.type !== "property" || p.key !== key),
      { type: "property", key, value: "armeabi-v7a,arm64-v8a" },
    ];
    return c;
  });

/**
 * A build made on EAS for testers or a store must reach a real server over
 * HTTPS. Without EXPO_PUBLIC_API_URL (an EAS environment variable per build
 * environment, see docs/test-builds.md) the app would fall back to localhost
 * and nobody, App Review included, could sign in. Local runs are not checked.
 */
function checkApiUrl() {
  const profile = process.env.EAS_BUILD_PROFILE ?? "";
  if (process.env.EAS_BUILD !== "true" || profile.endsWith("-development")) return;
  const url = process.env.EXPO_PUBLIC_API_URL ?? "";
  if (!url.startsWith("https://")) {
    throw new Error(
      `EXPO_PUBLIC_API_URL must be an https:// address for the "${profile}" build; got "${url}". ` +
        "Set it in the profile's EAS environment (docs/test-builds.md).",
    );
  }
}

function readVariant(): Variant {
  const v = process.env.APP_VARIANT ?? "sponsor";
  if (!(v in VARIANTS)) {
    throw new Error(`APP_VARIANT must be one of ${Object.keys(VARIANTS).join(", ")}; got "${v}"`);
  }
  return v as Variant;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = readVariant();
  checkApiUrl();
  const v = VARIANTS[variant];
  const projectId = process.env.EAS_PROJECT_ID || EAS_PROJECT_IDS[variant];

  const expo: ExpoConfig = {
    ...config,
    name: v.name,
    slug: `kafeel-${variant}`,
    scheme: v.scheme,
    version: "0.1.0",
    // Over-the-air updates (EAS Update, decision 0006). An update only reaches
    // builds with the same runtime version, so it counts up with every change
    // to the native part; CI checks that (scripts/native-version.mjs).
    runtimeVersion: String(nativeVersion),
    ...(projectId ? { updates: { url: `https://u.expo.dev/${projectId}` } } : {}),
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "light",
    ios: {
      bundleIdentifier: v.id,
      supportsTablet: false,
      // Sign in with Apple (sponsor app only; Apple requires it next to Google).
      usesAppleSignIn: variant === "sponsor",
      // Permission texts: SPONSOR_IOS_TEXTS. The microphone, camera and photo
      // texts are set through expo-image-picker's plugin below, which owns
      // those keys.
      ...(variant === "sponsor"
        ? {
            infoPlist: {
              NSLocationWhenInUseUsageDescription:
                SPONSOR_IOS_TEXTS.en.NSLocationWhenInUseUsageDescription,
            },
          }
        : {}),
    },
    // Arabic texts outside the app on Arabic phones: the name under the icon
    // and the iOS permission prompts. On iOS this also makes Arabic one of the
    // app's languages, so Arabic iPhones get the right-to-left system layout
    // (navigation bar, back gesture), as Android already does.
    ...(variant === "sponsor"
      ? {
          locales: {
            ar: {
              ios: { CFBundleDisplayName: "كفيل", ...SPONSOR_IOS_TEXTS.ar },
              android: { app_name: "كفيل" },
            },
          },
        }
      : {}),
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
      ...(process.env.GOOGLE_SERVICES_JSON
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
        // In-app subscription (expo-iap) is for the sponsor app only.
        ...(variant === "sponsor" ? [] : ["com.android.vending.BILLING"]),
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
      ["expo-notifications", { color: "#0F5B52" }],
      // Live screen sharing: the worker publishes (with LiveKit's screen-capture
      // foreground service), the sponsor watches.
      [
        "@livekit/react-native-expo-plugin",
        { android: { enableScreenShareService: variant === "worker" } },
      ],
      // expo-audio (listening to chat messages) is linked without its config
      // plugin on purpose: the plugin's defaults add microphone recording and
      // background playback, and the app only plays short clips on screen.
      //
      // Worker-only native modules stay behind `variant === "worker"` so the
      // sponsor app stays clean for store review. The worker app ships
      // for Android only (APK), and iOS builds do not link expo-location at all
      // (see "expo.autolinking" in package.json).
      ...(variant === "sponsor"
        ? [
            // App Store / Google Play subscription (decision 0005).
            "expo-iap",
            [
              "expo-image-picker",
              {
                photosPermission: SPONSOR_IOS_TEXTS.en.NSPhotoLibraryUsageDescription,
                cameraPermission: SPONSOR_IOS_TEXTS.en.NSCameraUsageDescription,
                // iOS needs this text (see SPONSOR_IOS_TEXTS); `false` would
                // delete it. Android's RECORD_AUDIO stays blocked (CALL_PERMISSIONS).
                microphonePermission: SPONSOR_IOS_TEXTS.en.NSMicrophoneUsageDescription,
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
      // Builds for App Store / Google Play (the *-production profiles) may only
      // sell through the store; test builds may still use the web sandbox gateway.
      storeBuild: (process.env.EAS_BUILD_PROFILE ?? "").endsWith("-production"),
      // Needed for EAS builds and push tokens.
      ...(projectId ? { eas: { projectId } } : {}),
      supportsRTL: true,
    },
  };
  return variant === "worker" ? withPhoneCpusOnly(withMonitoringToolFlag(expo)) : expo;
};
