import { consentResponseSchema } from "@kafeel/shared";
import { router } from "expo-router";
import { LocationSync } from "../../components/location-consent";
import { SettingsScreen } from "../../components/settings-screen";
import { Button, Card, Heading, Muted } from "../../components/ui";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

/**
 * Worker settings: language, sign-out, and starting location sharing after "not
 * now" or after the phone's location permission was turned off. That permission
 * is also how she stops (decision 0005); the consent text and the sharing
 * notification say so.
 */
export default function WorkerSettings() {
  const consent = useQuery(() => api("/v1/consent/location", consentResponseSchema));
  const c = consent.status === "ok" ? consent.data : null;
  return (
    <SettingsScreen>
      {c?.linkId && c.state !== "granted" ? (
        <>
          <Heading>{t.location.title}</Heading>
          <Card>
            <Muted>{t.location.notSharing}</Muted>
            {/* The full consent text again: agreeing is only possible under it. */}
            <Button
              icon="pin"
              label={t.location.start}
              kind="secondary"
              onPress={() => router.push("/worker/location")}
            />
          </Card>
        </>
      ) : null}
      {c?.linkId && c.state === "granted" ? <LocationSync state={c.state} /> : null}
    </SettingsScreen>
  );
}
