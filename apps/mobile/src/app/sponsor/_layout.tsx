import { Stack } from "expo-router";
import { RoleStack } from "../../components/role-layout";
import { t } from "../../lib/i18n";

export default function SponsorLayout() {
  return (
    <RoleStack only="sponsor">
      <Stack.Screen name="index" options={{ title: t.app.sponsor, headerShown: false }} />
      <Stack.Screen name="invite" options={{ title: t.links.inviteTitle }} />
      <Stack.Screen name="workers/[id]" options={{ title: "" }} />
      <Stack.Screen name="chat/[workerId]" options={{ title: t.chat.title }} />
      <Stack.Screen name="screen/[workerId]" options={{ title: t.screen.title }} />
      <Stack.Screen name="salary/[workerId]" options={{ title: t.salary.add }} />
      <Stack.Screen name="settings" options={{ title: t.settings.title }} />
    </RoleStack>
  );
}
