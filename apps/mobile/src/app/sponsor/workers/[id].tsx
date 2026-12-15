import {
  linkedWorkerResponseSchema,
  myLinksResponseSchema,
  salaryListResponseSchema,
} from "@kafeel/shared";
import { spacing } from "@kafeel/ui";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { SalaryList } from "../../../components/salary-list";
import {
  ActionTile,
  Avatar,
  Button,
  Card,
  ErrorView,
  Heading,
  Loading,
  Muted,
  Screen,
  Title,
} from "../../../components/ui";
import { WorkerLocationCard } from "../../../components/worker-location-card";
import { api, apiVoid } from "../../../lib/api";
import { confirmDestructive, showMessage } from "../../../lib/dialog";
import { format, formatDate, t } from "../../../lib/i18n";
import { useQuery } from "../../../lib/use-query";

/** One linked worker: chat, last location and salary history. */
export default function WorkerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const worker = useQuery(
    async () => (await api(`/v1/links/workers/${id}`, linkedWorkerResponseSchema)).worker,
    id,
  );
  const salaries = useQuery(
    async () => (await api(`/v1/salary/workers/${id}`, salaryListResponseSchema)).records,
    id,
  );
  const [busy, setBusy] = useState(false);

  if (worker.status === "loading") return <Loading />;
  if (worker.status === "error") return <ErrorView onRetry={() => void worker.reload()} />;
  const w = worker.data;

  async function unlink() {
    setBusy(true);
    try {
      const { links } = await api("/v1/links", myLinksResponseSchema);
      const link = links.find((l) => l.other.id === w.id);
      if (link) await apiVoid(`/v1/links/${link.id}/end`, { method: "POST" });
      router.back();
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: w.name }} />
      <Card>
        <View style={{ alignItems: "center", gap: spacing.xs, paddingTop: spacing.sm }}>
          <Avatar name={w.name} size={72} />
          <Title>{w.name}</Title>
          <Muted center>{format(t.links.linkedSince, { date: formatDate(w.linkedAt) })}</Muted>
        </View>
        <View style={{ flexDirection: "row", marginTop: spacing.sm }}>
          <ActionTile
            icon="chat"
            label={t.chat.open}
            onPress={() => router.push(`/sponsor/chat/${w.id}`)}
          />
          <ActionTile
            icon="screen"
            label={t.screen.title}
            onPress={() => router.push(`/sponsor/screen/${w.id}`)}
          />
          <ActionTile
            icon="money"
            label={t.salary.add}
            onPress={() => router.push(`/sponsor/salary/${w.id}`)}
          />
        </View>
      </Card>
      <WorkerLocationCard workerId={w.id} />
      <Heading>{t.salary.title}</Heading>
      {salaries.status === "ok" ? <SalaryList records={salaries.data} /> : null}
      <Button
        label={t.links.unlink}
        kind="dangerSoft"
        icon="close"
        busy={busy}
        onPress={() => confirmDestructive(t.links.unlinkConfirm, () => void unlink())}
      />
    </Screen>
  );
}
