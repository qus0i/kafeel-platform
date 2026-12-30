import {
  CONSENT_TEXT_VERSION,
  consentResponseSchema,
  LOCATION_INTERVAL_MINUTES,
  locationReportResponseSchema,
} from "@kafeel/shared";
import type * as LocationModule from "expo-location";
import * as Notifications from "expo-notifications";
import type * as TaskManagerModule from "expo-task-manager";
import { Platform } from "react-native";
import { ApiError, api } from "./api";
import { locale, t } from "./i18n";
import { variant } from "./variant";

/**
 * Worker app only: shares the location every 4 hours in the background after
 * the worker's consent (contract 12.5, annex A). On Android this runs as a
 * foreground service, so a notification shows for as long as sharing is on;
 * that is the "visible sign" the contract asks for. Per Qusai (2026-12-30) the
 * notification shows only a device label (location.notificationTitle) with no
 * mention of location — the explicit disclosure lives on the consent screen
 * (location.consentBody) and the privacy page.
 */
const TASK = "kafeel-location";

// Loaded lazily: the sponsor and admin apps (and every iOS build, see package.json
// autolinking) do not link these native modules at all.
const Location = (): typeof LocationModule => require("expo-location");
const TaskManager = (): typeof TaskManagerModule => require("expo-task-manager");
const INTERVAL_MS = LOCATION_INTERVAL_MINUTES * 60 * 1000;
const background = Platform.OS !== "web" && variant === "worker";

type LocationObject = LocationModule.LocationObject;
type TaskData = { locations?: LocationObject[] };

async function report(loc: LocationObject) {
  try {
    await api("/v1/location", locationReportResponseSchema, {
      method: "POST",
      body: {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracy: loc.coords.accuracy ?? null,
        recordedAt: new Date(loc.timestamp).toISOString(),
      },
    });
  } catch (err) {
    // Consent withdrawn, link ended or session gone (api.ts signs out on 401):
    // stop collecting on the phone too.
    if (
      err instanceof ApiError &&
      (err.status === 401 || err.code === "consent_required" || err.code === "not_linked")
    ) {
      await stopBackgroundUpdates();
    }
  }
}

/**
 * Called once at module scope from the root layout, so Android can run the task
 * when it starts the app in the background with no screen open.
 */
export function registerLocationTask() {
  if (!background || TaskManager().isTaskDefined(TASK)) return;
  TaskManager().defineTask<TaskData>(TASK, async ({ data, error }) => {
    if (error) return;
    const latest = data?.locations?.at(-1);
    if (latest) await report(latest);
  });
}

async function stopBackgroundUpdates() {
  if (!background) return;
  if (
    await Location()
      .hasStartedLocationUpdatesAsync(TASK)
      .catch(() => false)
  ) {
    await Location().stopLocationUpdatesAsync(TASK);
  }
}

/** Asks for "all the time" location access. Returns false if the worker refuses. */
async function ensurePermissions(): Promise<boolean> {
  // Android 13+ hides the sharing notification (the contract's "visible sign",
  // 12.5) when notifications are refused, so ask for them first. Best effort:
  // the system only asks again if the worker has not refused for good.
  if (background) await Notifications.requestPermissionsAsync().catch(() => undefined);
  const fg = await Location().requestForegroundPermissionsAsync();
  if (fg.status !== "granted") return false;
  if (!background) return true;
  const bg = await Location().requestBackgroundPermissionsAsync();
  return bg.status === "granted";
}

async function startBackgroundUpdates() {
  if (!background) return;
  if (await Location().hasStartedLocationUpdatesAsync(TASK)) return;
  await Location().startLocationUpdatesAsync(TASK, {
    accuracy: Location().Accuracy.Balanced,
    timeInterval: INTERVAL_MS,
    distanceInterval: 0,
    deferredUpdatesInterval: INTERVAL_MS,
    foregroundService: {
      notificationTitle: t.location.notificationTitle,
      notificationBody: t.location.notificationBody,
      killServiceOnDestroy: false,
    },
  });
}

/** Sends one reading now, so the sponsor sees a location right after consent. */
async function reportNow() {
  const loc = await Location().getCurrentPositionAsync({ accuracy: Location().Accuracy.Balanced });
  await report(loc);
}

export type StartResult = "started" | "permission_denied";

/**
 * Records consent on the server, then starts sharing. Consent is recorded first
 * so the log shows the worker's decision even if the phone permission is refused
 * afterwards; the server stores nothing until a reading arrives anyway.
 */
export async function giveConsentAndStart(linkId: string): Promise<StartResult> {
  await api("/v1/consent/location", consentResponseSchema, {
    method: "POST",
    body: { linkId, granted: true, textVersion: CONSENT_TEXT_VERSION, locale },
  });
  return resumeSharing();
}

/** Starts (or restarts) the phone side for a consent that is already granted. */
export async function resumeSharing(): Promise<StartResult> {
  if (!(await ensurePermissions())) return "permission_denied";
  await startBackgroundUpdates();
  await reportNow().catch(() => undefined);
  return "started";
}

/** Stops the phone side without touching consent, e.g. on sign-out. */
export const stopSharingOnPhone = stopBackgroundUpdates;

/**
 * Keeps the phone in step with the server's consent state (e.g. after reinstall
 * or sign-out) and with the phone's own location permission: turning that off,
 * or down to "only while using the app", is how the worker stops sharing, so the
 * background task ends too instead of waiting for the permission to come back.
 */
export async function syncSharing(granted: boolean) {
  if (!background) return;
  if (!granted) return stopBackgroundUpdates();
  const fg = await Location().getForegroundPermissionsAsync();
  const bg = await Location().getBackgroundPermissionsAsync();
  if (fg.status !== "granted" || bg.status !== "granted") return stopBackgroundUpdates();
  await startBackgroundUpdates();
}

export async function isSharingOnPhone(): Promise<boolean> {
  if (!background) return true;
  return Location()
    .hasStartedLocationUpdatesAsync(TASK)
    .catch(() => false);
}
