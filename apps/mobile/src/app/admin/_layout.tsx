import { colors } from "@kafeel/ui";
import { Redirect, Stack } from "expo-router";
import { Loading } from "../../components/ui";
import { useSession } from "../../lib/auth";
import { rtl, t } from "../../lib/i18n";
import { variant } from "../../lib/variant";

/** Admin screens exist only in the admin build and only for admin accounts. */
export default function AdminLayout() {
  const { data: session, isPending } = useSession();
  if (variant !== "admin") return <Redirect href="/" />;
  if (isPending) return <Loading />;
  if (session?.user.role !== "admin") return <Redirect href="/sign-in" />;

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBackTitle: t.common.back,
        headerTitleAlign: "center",
        contentStyle: { direction: rtl ? "rtl" : "ltr", backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: t.app.admin }} />
      <Stack.Screen name="sponsors/index" options={{ title: t.admin.sponsors }} />
      <Stack.Screen name="sponsors/[id]" options={{ title: "" }} />
      <Stack.Screen name="plan" options={{ title: t.admin.plan }} />
    </Stack>
  );
}
