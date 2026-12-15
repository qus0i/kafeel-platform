import type { Role } from "@kafeel/shared";
import { colors, fonts } from "@kafeel/ui";
import { Redirect, Stack } from "expo-router";
import { type ReactNode, useEffect } from "react";
import { useSession } from "../lib/auth";
import { rtl, t } from "../lib/i18n";
import { registerForPush } from "../lib/push";
import { stopScreenShare } from "../lib/screen-share";
import { roleFitsApp } from "../lib/variant";
import { Loading } from "./ui";

/** A stack of screens for one role, in the app that hosts that role. */
export function RoleStack({ only: role, children }: { only: Role; children: ReactNode }) {
  const { data: session, isPending } = useSession();
  const userId = session?.user.role === role ? session.user.id : null;
  useEffect(() => {
    // Admins get no pushes.
    if (userId && role !== "admin") void registerForPush().catch(() => undefined);
    // Signed out (or the session expired): nothing may keep streaming her screen.
    if (!userId && !isPending) void stopScreenShare();
  }, [userId, isPending, role]);

  if (!roleFitsApp(role)) return <Redirect href="/" />;
  if (isPending) return <Loading />;
  if (session?.user.role !== role) return <Redirect href="/sign-in" />;

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackTitle: t.common.back,
        headerTitleAlign: "center",
        headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerTintColor: colors.text,
        contentStyle: { direction: rtl ? "rtl" : "ltr", backgroundColor: colors.background },
      }}
    >
      {children}
    </Stack>
  );
}
