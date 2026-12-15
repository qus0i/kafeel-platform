import { adminStatsSchema } from "@kafeel/shared";
import { fonts, spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { Body, Card, ErrorView, Loading, Muted, Row, Title } from "../../components/ui";
import { api } from "../../lib/api";
import { rtl, t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

// "›" is mirrored automatically in right-to-left text, so it points the right way in both languages.

/** Dashboard: sponsor and worker counts (annex A-5, acceptance test 9). */
export default function AdminDashboard() {
  const stats = useQuery(() => api("/v1/admin/stats", adminStatsSchema));

  if (stats.status === "loading") return <Loading />;
  if (stats.status === "error") return <ErrorView onRetry={() => void stats.reload()} />;
  const { sponsors, workers } = stats.data;

  return (
    <ScrollView
      contentContainerStyle={{
        padding: spacing.md,
        gap: spacing.md,
        direction: rtl ? "rtl" : "ltr",
      }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void stats.reload()} />}
    >
      <Title>{t.admin.sponsors}</Title>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Stat label={t.admin.stats.sponsorsTotal} value={sponsors.total} />
        <Stat label={t.admin.stats.active} value={sponsors.active} />
        <Stat label={t.admin.stats.expired} value={sponsors.expired} />
        <Stat label={t.admin.stats.none} value={sponsors.none} />
        <Stat label={t.admin.stats.suspended} value={sponsors.suspended} />
      </View>

      <Title>{t.admin.workers}</Title>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Stat label={t.admin.stats.workersTotal} value={workers.total} />
        <Stat label={t.admin.stats.workersLinked} value={workers.linked} />
      </View>

      <Card onPress={() => router.push("/admin/sponsors")}>
        <Row>
          <Body bold>{t.admin.sponsors}</Body>
          <Text style={{ fontSize: 20 }}>›</Text>
        </Row>
      </Card>
      <Card onPress={() => router.push("/admin/reports")}>
        <Row>
          <Body bold>{t.admin.reports}</Body>
          <Text style={{ fontSize: 20 }}>›</Text>
        </Row>
      </Card>
      <Card onPress={() => router.push("/admin/plan")}>
        <Row>
          <Body bold>{t.admin.plan}</Body>
          <Text style={{ fontSize: 20 }}>›</Text>
        </Row>
      </Card>

      <Card onPress={() => router.push("/admin/settings")}>
        <Row>
          <Body bold>{t.settings.title}</Body>
          <Text style={{ fontSize: 20 }}>›</Text>
        </Row>
      </Card>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={{ flexBasis: "47%", flexGrow: 1 }}>
      <Card>
        <Text style={{ fontSize: 28, fontFamily: fonts.bold, textAlign: rtl ? "right" : "left" }}>
          {value}
        </Text>
        <Muted>{label}</Muted>
      </Card>
    </View>
  );
}
