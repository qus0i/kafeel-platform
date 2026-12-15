import { consentResponseSchema } from "@kafeel/shared";
import { useState } from "react";
import { SettingsScreen } from "../../components/settings-screen";
import { Button, Card, Heading, Muted, Notice } from "../../components/ui";
import { api } from "../../lib/api";
import { confirmDestructive, showMessage } from "../../lib/dialog";
import { format, formatDateTime, t } from "../../lib/i18n";
import { withdrawConsent } from "../../lib/location-sharing";
import { useQuery } from "../../lib/use-query";

/** Worker settings: language, sign-out, and withdrawing location consent at any time (12.4 c). */
export default function WorkerSettings() {
  const consent = useQuery(() => api("/v1/consent/location", consentResponseSchema));
  const [busy, setBusy] = useState(false);

  async function stop(linkId: string) {
    setBusy(true);
    try {
      await withdrawConsent(linkId);
      await consent.reload();
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  const c = consent.status === "ok" ? consent.data : null;
  return (
    <SettingsScreen>
      {c?.sponsorName ? (
        <>
          <Heading>{t.location.title}</Heading>
          {c.state === "granted" ? (
            <Card>
              <Notice icon="pin">
                {format(t.location.sharing, { sponsor: c.sponsorName })}
                {c.updatedAt ? ` · ${formatDateTime(c.updatedAt)}` : ""}
              </Notice>
              <Button
                icon="stop"
                label={t.location.stop}
                kind="dangerSoft"
                busy={busy}
                onPress={() => {
                  const linkId = c.linkId;
                  if (linkId) confirmDestructive(t.location.stopConfirm, () => void stop(linkId));
                }}
              />
            </Card>
          ) : (
            <Muted>{t.location.notSharing}</Muted>
          )}
        </>
      ) : null}
    </SettingsScreen>
  );
}
