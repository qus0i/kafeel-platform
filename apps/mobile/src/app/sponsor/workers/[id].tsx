import { linkedWorkerResponseSchema, myLinksResponseSchema } from "@kafeel/shared";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Button, ErrorView, Loading, Muted, Screen, Title } from "../../../components/ui";
import { WorkerLocationCard } from "../../../components/worker-location-card";
import { api, apiVoid } from "../../../lib/api";
import { confirmDestructive, showMessage } from "../../../lib/dialog";
import { format, formatDate, t } from "../../../lib/i18n";
import { useQuery } from "../../../lib/use-query";

/** One linked worker: last location; the salary section is added in the next step. */
export default function WorkerDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const worker = useQuery(
    async () => (await api(`/v1/links/workers/${id}`, linkedWorkerResponseSchema)).worker,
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
      <Title>{w.name}</Title>
      <Muted>{format(t.links.linkedSince, { date: formatDate(w.linkedAt) })}</Muted>
      <WorkerLocationCard workerId={w.id} />
      <Button
        label={t.links.unlink}
        kind="danger"
        busy={busy}
        onPress={() => confirmDestructive(t.links.unlinkConfirm, () => void unlink())}
      />
    </Screen>
  );
}
