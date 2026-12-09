import type { Role } from "@kafeel/shared";
import { colors, fonts } from "@kafeel/ui";
import { Redirect, Stack } from "expo-router";
import { type ReactNode, useEffect } from "react";
import { useSession } from "../lib/auth";
import { rtl, t } from "../lib/i18n";
import { registerForPush } from "../lib/push";
import { variant } from "../lib/variant";
import { Loading } from "./ui";

/** A stack of screens that exists only in one app variant and only for that role. */
export function RoleStack({ only: role, children }: { only: Role; children: ReactNode }) {
  const { data: session, isPending } = useSession();
  const userId = session?.user.role === role ? session.user.id : null;
  useEffect(() => {
    if (userId) void registerForPush().catch(() => undefined);
  }, [userId]);

  if (variant !== role) return <Redirect href="/" />;
  if (isPending) return <Loading />;
  if (session?.user.role !== role) return <Redirect href="/sign-in" />;

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackTitle: t.common.back,
        headerTitleAlign: "center",
        headerTitleStyle: { fontFamily: fonts.semibold },
        contentStyle: { direction: rtl ? "rtl" : "ltr", backgroundColor: colors.background },
      }}
    >
      {children}
    </Stack>
  );
}
