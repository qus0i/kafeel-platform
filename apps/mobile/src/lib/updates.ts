import { type AppRelease, isStoreUrl, latestReleaseResponseSchema } from "@kafeel/shared";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { API_URL } from "./config";
import { storeBuild, variant } from "./variant";

/**
 * Updates are mandatory (decision 0006). Two kinds:
 * - content: screens, text and features, over the air (EAS Update);
 * - build: a new APK or store version, when the native part changed.
 * Nobody is locked out by a failure: when a check fails, the app just opens.
 */

/** The native part of the installed app; over-the-air updates never change it. */
const nativeVersion = Number(Updates.runtimeVersion || Constants.expoConfig?.runtimeVersion);

/** What to show in Settings and quote to support: "0.1.0 (3) · 1a2b3c4d". */
export const versionLabel = [
  `${Constants.expoConfig?.version} (${nativeVersion})`,
  ...(Updates.isEmbeddedLaunch || !Updates.updateId ? [] : [Updates.updateId.slice(0, 8)]),
].join(" · ");

/** The build this phone must install, if any. */
let requiredBuild: AppRelease | null = null;
/** Work in progress that restarting the app would lose. */
const holds = new Set<symbol>();

const subscribers = new Set<() => void>();
function changed() {
  for (const s of subscribers) s();
}
function subscribe(cb: () => void) {
  subscribers.add(cb);
  return () => subscribers.delete(cb);
}

export const useRequiredBuild = () => useSyncExternalStore(subscribe, () => requiredBuild);
export const useUpdatesHeld = () => useSyncExternalStore(subscribe, () => holds.size > 0);

/**
 * Keeps the update page away while `active`: unsent text, a half-filled form, a
 * live screen, a payment. The page shows as soon as the work is done.
 */
export function useHoldUpdates(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const hold = Symbol();
    holds.add(hold);
    changed();
    return () => {
      holds.delete(hold);
      changed();
    };
  }, [active]);
}

async function checkBuild() {
  const platform = Platform.OS === "ios" ? "ios" : "android";
  const res = await fetch(`${API_URL}/v1/releases/latest?app=${variant}&platform=${platform}`);
  if (!res.ok) throw new Error(`releases ${res.status}`);
  const { release } = latestReleaseResponseSchema.parse(await res.json());
  // The sponsor app from a store must be updated by that store, never by an
  // APK (Google Play: Device and Network Abuse; Apple 2.5.2).
  const storeOnly = storeBuild && variant === "sponsor";
  const usable = release && (!storeOnly || isStoreUrl(release.url));
  requiredBuild = usable && release.nativeVersion > nativeVersion ? release : null;
  changed();
}

/** Not in development, nor on web (local testing). */
const canUpdateContent = Updates.isEnabled && !__DEV__ && Platform.OS !== "web";
const MIN_INTERVAL_MS = 60_000;
let lastCheck = 0;

/**
 * Looks for both kinds. Called when the app starts, comes back to the front, or
 * the "new update" notification is tapped (`force`). At the start expo-updates
 * looks for content by itself. Resolves to whether something is waiting;
 * rejects when nothing was found but a check failed.
 */
export async function checkForUpdates({ start = false, force = false } = {}): Promise<boolean> {
  // While a build is asked for, always look: it may have been withdrawn.
  if (!force && !requiredBuild && Date.now() - lastCheck < MIN_INTERVAL_MS) return false;
  lastCheck = Date.now();
  const [build, content] = await Promise.allSettled([
    checkBuild(),
    canUpdateContent && !start ? Updates.checkForUpdateAsync() : null,
  ]);
  // Offline since the build was asked for: she cannot download it now either.
  if (build.status === "rejected" && requiredBuild) {
    requiredBuild = null;
    changed();
  }
  const found = content.status === "fulfilled" ? content.value : null;
  if (requiredBuild || found?.isAvailable || found?.isRollBackToEmbedded) return true;
  for (const check of [build, content]) {
    if (check.status === "rejected") {
      lastCheck = 0;
      throw check.reason;
    }
  }
  return false;
}

/** Downloads the waiting content (or waits for the download already running) and restarts into it. */
export async function installContent() {
  await Updates.fetchUpdateAsync();
  await Updates.reloadAsync();
}
