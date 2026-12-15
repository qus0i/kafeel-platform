import { Stack } from "expo-router";
import { RoleStack } from "../../components/role-layout";
import { t } from "../../lib/i18n";

/** Admin screens exist only in the admin build and only for admin accounts. */
export default function AdminLayout() {
  return (
    <RoleStack only="admin">
      <Stack.Screen name="index" options={{ title: t.app.admin }} />
      <Stack.Screen name="sponsors/index" options={{ title: t.admin.sponsors }} />
      <Stack.Screen name="sponsors/[id]" options={{ title: "" }} />
      <Stack.Screen name="reports" options={{ title: t.admin.reports }} />
      <Stack.Screen name="plan" options={{ title: t.admin.plan }} />
      <Stack.Screen name="settings" options={{ title: t.settings.title }} />
    </RoleStack>
  );
}
