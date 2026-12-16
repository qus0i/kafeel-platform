import { type ConsentResponse, consentResponseSchema } from "@kafeel/shared";
import { colors, fonts } from "@kafeel/ui";
import { useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { api } from "../lib/api";
import { showMessage } from "../lib/dialog";
import { format, t } from "../lib/i18n";
import {
  giveConsentAndStart,
  isSharingOnPhone,
  resumeSharing,
  syncSharing,
} from "../lib/location-sharing";
import { useQuery } from "../lib/use-query";
import { Body, Button, Card, IconTile, Muted, Notice, start } from "./ui";

/**
 * Worker home section: the consent form of annex C in her language before any
 * location is collected, and a visible "your location is shared" sign after.
 */
export function LocationConsentSection() {
  const consent = useQuery(() => api("/v1/consent/location", consentResponseSchema));
  const [phoneOn, setPhoneOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);

  const state = consent.status === "ok" ? consent.data.state : null;
  useEffect(() => {
    if (state === null) return;
    void syncSharing(state === "granted")
      .then(isSharingOnPhone)
      .then(setPhoneOn);
  }, [state]);

  if (consent.status !== "ok" || !consent.data.sponsorName) return null;
  const c: ConsentResponse = consent.data;
  const sponsor = c.sponsorName ?? "";
  const linkId = c.linkId;

  async function share(first: boolean) {
    if (first && !linkId) return;
    setBusy(true);
    try {
      const result = first && linkId ? await giveConsentAndStart(linkId) : await resumeSharing();
      setDenied(result === "permission_denied");
      setPhoneOn(await isSharingOnPhone());
      await consent.reload();
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  if (c.state === "granted") {
    return (
      <>
        <Notice icon="pin">{format(t.location.sharing, { sponsor })}</Notice>
        {!phoneOn || denied ? (
          <Card>
            {/* Play's prominent disclosure comes before every permission prompt,
                also when sharing restarts on a new phone or after a refusal. */}
            <Body bold>{t.location.backgroundNote}</Body>
            <Muted>{t.location.permissionNeeded}</Muted>
            <Button label={t.location.start} onPress={() => void share(false)} busy={busy} />
            <Button
              icon="settings"
              label={t.location.openSettings}
              kind="secondary"
              onPress={() => void Linking.openSettings()}
            />
          </Card>
        ) : null}
      </>
    );
  }

  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconTile icon="pin" />
        <Text
          style={{
            flex: 1,
            fontFamily: fonts.bold,
            fontSize: 18,
            color: colors.text,
            textAlign: start,
          }}
        >
          {t.location.consentTitle}
        </Text>
      </View>
      <Body>{format(t.location.consentBody, { sponsor })}</Body>
      {/* Google Play's prominent disclosure for background location must say
          "location" and "when the app is closed"; shown before the permission. */}
      <Body bold>{t.location.backgroundNote}</Body>
      {denied ? <Muted>{t.location.permissionNeeded}</Muted> : null}
      <Button icon="check" label={t.location.agree} onPress={() => void share(true)} busy={busy} />
    </Card>
  );
}
