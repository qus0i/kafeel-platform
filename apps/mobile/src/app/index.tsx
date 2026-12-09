import { colors, radius, spacing } from "@kafeel/ui";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { API_URL, fetchHealth } from "../lib/api";
import { rtl, t } from "../lib/i18n";
import { variant } from "../lib/variant";

type ApiState = { kind: "loading" } | { kind: "ok"; version: string } | { kind: "error" };

/** Placeholder home screen: shows which app this is and whether the API is reachable. */
export default function Home() {
  const [api, setApi] = useState<ApiState>({ kind: "loading" });

  useEffect(() => {
    fetchHealth()
      .then((h) => setApi({ kind: "ok", version: h.version }))
      .catch(() => setApi({ kind: "error" }));
  }, []);

  return (
    <SafeAreaView style={[styles.container, { direction: rtl ? "rtl" : "ltr" }]}>
      <Text style={styles.title}>{t.app[variant]}</Text>
      <Text style={styles.subtitle}>{t.home.comingSoon}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>API</Text>
        <Text style={styles.value}>
          {api.kind === "loading" && "…"}
          {api.kind === "ok" && `✓ ${api.version}`}
          {api.kind === "error" && `✗ ${API_URL}`}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { fontSize: 32, fontWeight: "700", color: colors.text },
  subtitle: { fontSize: 16, color: colors.textMuted },
  card: {
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: "row",
    gap: spacing.sm,
  },
  label: { fontWeight: "600", color: colors.text },
  value: { color: colors.textMuted },
});
