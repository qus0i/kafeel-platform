import { type ChatReport, chatReportListSchema } from "@kafeel/shared";
import { useState } from "react";
import {
  Badge,
  Body,
  Button,
  Card,
  EmptyState,
  ErrorView,
  Loading,
  Muted,
  Screen,
} from "../../components/ui";
import { api, apiVoid } from "../../lib/api";
import { confirmDestructive, showMessage } from "../../lib/dialog";
import { format, formatDateTime, t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

/**
 * Messages users reported (App Store 1.2, Google Play UGC): the admin reads the
 * reported text only, can suspend the sender and marks the report handled.
 */
export default function Reports() {
  const reports = useQuery(() => api("/v1/admin/reports", chatReportListSchema));
  const [busy, setBusy] = useState<string | null>(null);

  if (reports.status === "loading") return <Loading />;
  if (reports.status === "error") return <ErrorView onRetry={() => void reports.reload()} />;

  async function run(key: string, path: string) {
    setBusy(key);
    try {
      await apiVoid(path, { method: "POST" });
      await reports.reload();
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      {reports.data.reports.length === 0 ? (
        <EmptyState icon="shield" title={t.admin.reportsNone} />
      ) : null}
      {reports.data.reports.map((r: ChatReport) => (
        <Card key={r.id}>
          <Muted>
            {`${format(t.admin.reportLine, { reporter: r.reporter.name, reported: r.reported.name })} · ${formatDateTime(r.createdAt)}`}
          </Muted>
          <Body bold>{r.body}</Body>
          {r.reason ? <Muted>{format(t.admin.reportReason, { reason: r.reason })}</Muted> : null}
          {r.reported.suspended ? null : (
            <Button
              label={format(t.admin.reportSuspend, { name: r.reported.name })}
              kind="dangerSoft"
              busy={busy === `s-${r.id}`}
              onPress={() =>
                confirmDestructive(
                  t.admin.reportSuspendConfirm,
                  () => void run(`s-${r.id}`, `/v1/admin/users/${r.reported.id}/suspend`),
                )
              }
            />
          )}
          {r.status === "open" ? (
            <Button
              label={t.admin.reportResolve}
              busy={busy === `r-${r.id}`}
              onPress={() => void run(`r-${r.id}`, `/v1/admin/reports/${r.id}/resolve`)}
            />
          ) : (
            <Badge tone="ok" label={t.admin.reportResolved} />
          )}
        </Card>
      ))}
    </Screen>
  );
}
