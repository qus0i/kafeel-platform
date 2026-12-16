import { ADMIN_LOCALES } from "@kafeel/i18n";
import { Redirect, Stack, useSegments } from "expo-router";
import { useEffect } from "react";
import { RoleStack } from "../../components/role-layout";
import { useSession } from "../../lib/auth";
import { locale, setLocale, t } from "../../lib/i18n";

/** Admin screens: in the sponsor app, for admin accounts only (no separate admin app). */
export default function AdminLayout() {
  // Admin screens are Arabic and English only (annex A-2). The sponsor app may
  // be in another language (device language or an earlier sponsor session):
  // switch to Arabic, which saves the choice and reloads the app once.
  const { data: session } = useSession();
  const wrongLocale = session?.user.role === "admin" && !ADMIN_LOCALES.includes(locale);
  useEffect(() => {
    if (wrongLocale) void setLocale("ar");
  }, [wrongLocale]);
  // Admin endpoints refuse an admin without the authenticator app (decision
  // 0002), so every admin screen waits until it is set up.
  const segments = useSegments();
  const needsApp = session?.user.role === "admin" && session.user.twoFactorEnabled !== true;
  if (needsApp && segments.at(-1) !== "security") return <Redirect href="/admin/security" />;
  return (
    <RoleStack only="admin">
      <Stack.Screen name="index" options={{ title: t.app.admin }} />
      <Stack.Screen name="sponsors/index" options={{ title: t.admin.sponsors }} />
      <Stack.Screen name="sponsors/[id]" options={{ title: "" }} />
      <Stack.Screen name="reports" options={{ title: t.admin.reports }} />
      <Stack.Screen name="plan" options={{ title: t.admin.plan }} />
      <Stack.Screen name="settings" options={{ title: t.settings.title }} />
      <Stack.Screen name="security" options={{ title: t.admin.twoFactor.title }} />
    </RoleStack>
  );
}
