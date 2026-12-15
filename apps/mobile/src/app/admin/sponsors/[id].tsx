import { adminSponsorDetailSchema, formatMinor } from "@kafeel/shared";
import { spacing } from "@kafeel/ui";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { z } from "zod";
import { SponsorBadges } from "../../../components/status-badge";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorView,
  Heading,
  InfoRow,
  ListGroup,
  ListItem,
  Loading,
  Muted,
  Screen,
  Title,
} from "../../../components/ui";
import { api, apiVoid } from "../../../lib/api";
import { confirmDestructive, showMessage } from "../../../lib/dialog";
import { format, formatDate, t } from "../../../lib/i18n";
import { useQuery } from "../../../lib/use-query";

const sponsorResponseSchema = z.object({ sponsor: adminSponsorDetailSchema });

/** One subscriber: status, linked workers (names only), payments, suspend/activate. */
export default function SponsorDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sponsor = useQuery(
    async () => (await api(`/v1/admin/sponsors/${id}`, sponsorResponseSchema)).sponsor,
    id,
  );
  const [busy, setBusy] = useState(false);

  if (sponsor.status === "loading") return <Loading />;
  if (sponsor.status === "error") return <ErrorView onRetry={() => void sponsor.reload()} />;
  const s = sponsor.data;

  async function toggle() {
    setBusy(true);
    try {
      await apiVoid(`/v1/admin/users/${s.id}/${s.suspended ? "activate" : "suspend"}`, {
        method: "POST",
      });
      await sponsor.reload();
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  function confirmToggle() {
    if (s.suspended) return void toggle();
    confirmDestructive(t.admin.detail.suspendConfirm, () => void toggle());
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: s.name }} />
      <Card>
        <View style={{ alignItems: "center", gap: spacing.xs, paddingTop: spacing.sm }}>
          <Avatar name={s.name} size={64} />
          <Title>{s.name}</Title>
          <Muted center>{s.email}</Muted>
          <SponsorBadges sponsor={s} />
        </View>
        <InfoRow label={t.admin.detail.joined} value={formatDate(s.createdAt)} />
        <InfoRow
          label={t.admin.detail.subscription}
          value={
            s.subscription.endsAt
              ? format(
                  s.subscription.status === "active" ? t.admin.list.endsAt : t.admin.list.endedAt,
                  { date: formatDate(s.subscription.endsAt) },
                )
              : t.admin.status.none
          }
        />
      </Card>

      <Heading>{t.admin.detail.linkedWorkers}</Heading>
      {s.workers.length === 0 ? (
        <EmptyState icon="users" title={t.admin.detail.noWorkers} />
      ) : (
        <ListGroup>
          {s.workers.map((w) => (
            <ListItem
              key={w.id}
              leading={<Avatar name={w.name} size={40} />}
              title={w.name}
              subtitle={formatDate(w.linkedAt)}
            />
          ))}
        </ListGroup>
      )}

      <Heading>{t.admin.detail.payments}</Heading>
      {s.payments.length === 0 ? (
        <EmptyState icon="card" title={t.admin.detail.noPayments} />
      ) : (
        <ListGroup>
          {s.payments.map((p) => (
            <ListItem
              key={p.id}
              icon="card"
              title={`${formatMinor(p.amountMinor, p.currency)} ${p.currency}`}
              subtitle={`${t.admin.detail.paymentStatus[p.status]} · ${formatDate(p.paidAt ?? p.createdAt)}`}
            />
          ))}
        </ListGroup>
      )}

      <Button
        label={s.suspended ? t.admin.detail.activate : t.admin.detail.suspend}
        kind={s.suspended ? "primary" : "dangerSoft"}
        busy={busy}
        onPress={confirmToggle}
      />
    </Screen>
  );
}
