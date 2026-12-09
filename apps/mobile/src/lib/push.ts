import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { apiVoid } from "./api";
import { variant } from "./variant";

const STORED_TOKEN = "kafeel-push-token";
const enabled = Platform.OS !== "web" && (variant === "sponsor" || variant === "worker");

if (enabled) {
  // Show notifications that arrive while the app is open, too.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** The EAS project id, set in app.config.ts once the Expo account exists. */
function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId;
}

/**
 * Asks for notification permission and registers this phone's Expo push token
 * with the API. On Android 13+ the same permission also lets the location
 * sharing notification show. Quietly does nothing when refused or not set up.
 */
export async function registerForPush() {
  if (!enabled) return;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Kafeel",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const { granted } = await Notifications.requestPermissionsAsync();
  const id = projectId();
  if (!granted || !id) return;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
  await apiVoid("/v1/notify/tokens", {
    method: "PUT",
    body: { token, platform: Platform.OS === "ios" ? "ios" : "android" },
  });
  await SecureStore.setItemAsync(STORED_TOKEN, token);
}

/**
 * Called before signing out. Best effort: the server also drops the token when
 * this session ends (push_tokens.session_id cascades), so a failed DELETE here
 * does not leave the phone receiving the account's notifications.
 */
export async function unregisterPush() {
  if (!enabled) return;
  const token = await SecureStore.getItemAsync(STORED_TOKEN);
  if (!token) return;
  await apiVoid("/v1/notify/tokens", { method: "DELETE", body: { token } }).catch(() => undefined);
  await SecureStore.deleteItemAsync(STORED_TOKEN);
}
