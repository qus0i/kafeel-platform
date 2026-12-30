import { Alert, Platform } from "react-native";
import { t } from "./i18n";

/** Asks before a destructive step; on web (local testing) uses the browser dialog. */
export function confirmDestructive(message: string, onConfirm: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(message)) onConfirm();
    return;
  }
  Alert.alert("", message, [
    { text: t.common.cancel, style: "cancel" },
    { text: t.common.confirm, style: "destructive", onPress: onConfirm },
  ]);
}

export function showMessage(message: string) {
  if (Platform.OS === "web") window.alert(message);
  // Without a button of our own Android writes an English "OK" in every language.
  else Alert.alert("", message, [{ text: t.common.ok }]);
}
