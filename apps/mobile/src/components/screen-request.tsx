import { maybeScreenSessionResponseSchema } from "@kafeel/shared";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { showMessage } from "../lib/dialog";
import { format, t } from "../lib/i18n";
import { listen } from "../lib/realtime";
import { acceptScreenShare, stopScreenShare, useScreenShare } from "../lib/screen-share";
import { useQuery } from "../lib/use-query";
import { Body, Button, Card, Heading, Notice, Row } from "./ui";

/**
 * Worker home: the sponsor's screen-share request with Accept / Decline
 * (each session needs her own yes, contract 12.4 b), or the running session
 * with Stop. Nothing starts without her tap.
 */
export function ScreenRequestSection() {
  const share = useScreenShare();
  const pending = useQuery(
    async () => (await api("/v1/screen/mine/pending", maybeScreenSessionResponseSchema)).session,
  );
  const [busy, setBusy] = useState(false);
  const reload = pending.reload;

  useEffect(
    () => listen({ screen: () => void reload(), connected: () => void reload() }),
    [reload],
  );

  if (share.status === "sharing") {
    return (
      <Card>
        <Notice tone="warn" icon="screen">
          {format(t.screen.sharing, { name: share.session.sponsorName })}
        </Notice>
        <Button
          icon="stop"
          label={t.screen.stop}
          kind="danger"
          onPress={() => void stopScreenShare()}
        />
      </Card>
    );
  }
  if (share.status === "starting") {
    return <Notice icon="screen">{t.screen.connecting}</Notice>;
  }
  if (pending.status !== "ok" || !pending.data) return null;
  const request = pending.data;

  async function accept() {
    setBusy(true);
    try {
      await acceptScreenShare(request.id);
    } catch {
      showMessage(t.screen.failed);
    } finally {
      setBusy(false);
      void reload();
    }
  }

  async function decline() {
    setBusy(true);
    await stopScreenShare(request.id);
    setBusy(false);
    void reload();
  }

  return (
    <Card>
      <Heading>{t.screen.requestTitle}</Heading>
      <Body>{format(t.screen.requestBody, { name: request.sponsorName })}</Body>
      <Row>
        <Button grow label={t.screen.accept} onPress={() => void accept()} busy={busy} />
        <Button
          grow
          label={t.screen.decline}
          kind="secondary"
          onPress={() => void decline()}
          disabled={busy}
        />
      </Row>
    </Card>
  );
}
