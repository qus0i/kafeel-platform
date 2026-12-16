import { adminStatsSchema } from "@kafeel/shared";
import { colors, fonts, spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import type { IconName } from "../../components/icon";
import {
  Card,
  ErrorView,
  Heading,
  IconTile,
  ListGroup,
  ListItem,
  Loading,
  Muted,
} from "../../components/ui";
import { api } from "../../lib/api";
import { rtl, t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

/** Dashboard: sponsor and worker counts (annex A-5, acceptance test 9). */
export default function AdminDashboard() {
  const stats = useQuery(() => api("/v1/admin/stats", adminStatsSchema));

  if (stats.status === "loading") return <Loading />;
  if (stats.status === "error") return <ErrorView onRetry={() => void stats.reload()} />;
  const { sponsors, workers } = stats.data;

  return (
    <ScrollView
      contentContainerStyle={{
        padding: spacing.md + 4,
        gap: spacing.md,
        paddingBottom: spacing.xl,
        direction: rtl ? "rtl" : "ltr",
      }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void stats.reload()} />}
    >
      <Heading>{t.admin.sponsors}</Heading>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Stat icon="users" label={t.admin.stats.sponsorsTotal} value={sponsors.total} />
        <Stat icon="check" label={t.admin.stats.active} value={sponsors.active} />
        <Stat icon="card" label={t.admin.stats.expired} value={sponsors.expired} />
        <Stat icon="user" label={t.admin.stats.none} value={sponsors.none} />
        <Stat icon="stop" label={t.admin.stats.suspended} value={sponsors.suspended} />
      </View>

      <Heading>{t.admin.workers}</Heading>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Stat icon="users" label={t.admin.stats.workersTotal} value={workers.total} />
        <Stat icon="link" label={t.admin.stats.workersLinked} value={workers.linked} />
      </View>

      <ListGroup>
        <ListItem
          icon="users"
          title={t.admin.sponsors}
          onPress={() => router.push("/admin/sponsors")}
        />
        <ListItem
          icon="info"
          title={t.admin.reports}
          onPress={() => router.push("/admin/reports")}
        />
        <ListItem icon="card" title={t.admin.plan} onPress={() => router.push("/admin/plan")} />
        <ListItem
          icon="shield"
          title={t.admin.twoFactor.title}
          onPress={() => router.push("/admin/security")}
        />
        <ListItem
          icon="settings"
          title={t.settings.title}
          onPress={() => router.push("/admin/settings")}
        />
      </ListGroup>
    </ScrollView>
  );
}

function Stat({ icon, label, value }: { icon: IconName; label: string; value: number }) {
  return (
    <View style={{ flexBasis: "47%", flexGrow: 1 }}>
      <Card>
        <IconTile icon={icon} size={36} />
        <Text
          style={{
            fontSize: 28,
            fontFamily: fonts.bold,
            color: colors.text,
            textAlign: rtl ? "right" : "left",
          }}
        >
          {value}
        </Text>
        <Muted>{label}</Muted>
      </Card>
    </View>
  );
}
