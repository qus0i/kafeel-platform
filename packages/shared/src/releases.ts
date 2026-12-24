import { z } from "zod";

/** The two apps. The sponsor app also hosts the admin screens. */
export const APPS = ["sponsor", "worker"] as const;
export const RELEASE_PLATFORMS = ["android", "ios"] as const;

const app = z.enum(APPS);
const platform = z.enum(RELEASE_PLATFORMS);
/** Counts up with every change that needs a new build (apps/mobile/native-version.json). */
const nativeVersion = z.number().int().positive();

/**
 * The newest installable build of an app. Phones with an older native version
 * must install it before they can go on; changes that do not need a new build
 * travel over the air instead (EAS Update) and never appear here.
 */
export const appReleaseSchema = z.object({
  app,
  platform,
  nativeVersion,
  /** The APK, or the app's page in the store. */
  url: z.url({ protocol: /^https$/ }),
});
export type AppRelease = z.infer<typeof appReleaseSchema>;

export const latestReleaseQuerySchema = z.object({ app, platform });
/** `release` is null until a build is published on this server. */
export const latestReleaseResponseSchema = z.object({ release: appReleaseSchema.nullable() });

/** `platform` limits the push to one platform, e.g. a new build for Android only. */
export const announceUpdateSchema = z.object({ app, platform: platform.optional() });
export const announceUpdateResponseSchema = z.object({ devices: z.number().int() });

export const releaseParamsSchema = z.object({
  app,
  platform,
  nativeVersion: z.coerce.number().int().positive(),
});

const STORE_HOSTS = ["play.google.com", "apps.apple.com"];

/** An app from a store may only send people back to that store for a new build. */
export function isStoreUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && STORE_HOSTS.includes(hostname);
  } catch {
    return false;
  }
}

/** Public APK files in the files Worker: /apk/worker/3.apk. */
export const APK_PATH_PATTERN = /^apk\/(sponsor|worker)\/[1-9]\d{0,5}\.apk$/;
