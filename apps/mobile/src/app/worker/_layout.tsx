import { Stack } from "expo-router";
import { RoleStack } from "../../components/role-layout";
import { t } from "../../lib/i18n";

export default function WorkerLayout() {
  return (
    <RoleStack only="worker">
      <Stack.Screen name="index" options={{ title: t.app.worker, headerShown: false }} />
      <Stack.Screen name="chat" options={{ title: t.chat.title }} />
      <Stack.Screen name="settings" options={{ title: t.settings.title }} />
      <Stack.Screen name="location" options={{ title: t.location.title }} />
    </RoleStack>
  );
}
