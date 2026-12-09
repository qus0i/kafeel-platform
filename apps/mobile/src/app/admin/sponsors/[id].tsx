import { adminSponsorDetailSchema, formatMinor } from "@kafeel/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Platform } from "react-native";
import { z } from "zod";
import { SponsorBadges } from "../../../components/status-badge";
import {
  Body,
  Button,
  Card,
  ErrorView,
  Loading,
  Muted,
  Row,
  Screen,
  Title,
} from "../../../components/ui";
import { api, apiVoid } from "../../../lib/api";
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
      alertMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  function confirmToggle() {
    if (s.suspended) return void toggle();
    confirm(t.admin.detail.suspendConfirm, () => void toggle());
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: s.name }} />
      <Title>{s.name}</Title>
      <Muted>{s.email}</Muted>
      <SponsorBadges sponsor={s} />

      <Card>
        <Row>
          <Muted>{t.admin.detail.joined}</Muted>
          <Body>{formatDate(s.createdAt)}</Body>
        </Row>
        <Row>
          <Muted>{t.admin.detail.subscription}</Muted>
          <Body>
            {s.subscription.endsAt
              ? format(
                  s.subscription.status === "active" ? t.admin.list.endsAt : t.admin.list.endedAt,
                  {
                    date: formatDate(s.subscription.endsAt),
                  },
                )
              : t.admin.status.none}
          </Body>
        </Row>
      </Card>

      <Title>{t.admin.detail.linkedWorkers}</Title>
      {s.workers.length === 0 ? (
        <Muted>{t.admin.detail.noWorkers}</Muted>
      ) : (
        s.workers.map((w) => (
          <Card key={w.id}>
            <Row>
              <Body>{w.name}</Body>
              <Muted>{formatDate(w.linkedAt)}</Muted>
            </Row>
          </Card>
        ))
      )}

      <Title>{t.admin.detail.payments}</Title>
      {s.payments.length === 0 ? (
        <Muted>{t.admin.detail.noPayments}</Muted>
      ) : (
        s.payments.map((p) => (
          <Card key={p.id}>
            <Row>
              <Body bold>{`${formatMinor(p.amountMinor, p.currency)} ${p.currency}`}</Body>
              <Muted>{t.admin.detail.paymentStatus[p.status]}</Muted>
            </Row>
            <Muted>{formatDate(p.paidAt ?? p.createdAt)}</Muted>
          </Card>
        ))
      )}

      <Button
        label={s.suspended ? t.admin.detail.activate : t.admin.detail.suspend}
        kind={s.suspended ? "primary" : "danger"}
        busy={busy}
        onPress={confirmToggle}
      />
    </Screen>
  );
}

function confirm(message: string, onConfirm: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(message)) onConfirm();
    return;
  }
  Alert.alert("", message, [
    { text: t.common.cancel, style: "cancel" },
    { text: t.common.confirm, style: "destructive", onPress: onConfirm },
  ]);
}

function alertMessage(message: string) {
  if (Platform.OS === "web") window.alert(message);
  else Alert.alert("", message);
}
