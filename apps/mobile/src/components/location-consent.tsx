import { CONSENT_TEXT_VERSION, type ConsentResponse } from "@kafeel/shared";
import { colors, fonts, spacing } from "@kafeel/ui";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { showMessage } from "../lib/dialog";
import { format, t } from "../lib/i18n";
import {
  giveConsentAndStart,
  isSharingOnPhone,
  resumeSharing,
  syncSharing,
} from "../lib/location-sharing";
import { openLegal } from "./legal-links";
import { Logo } from "./logo";
import { Avatar, Body, Button, Card, ListItem, Muted, Screen, start } from "./ui";

// Stored per link and consent-text version so a new sponsor or updated wording shows once.
const dismissKey = (linkId: string) => `kafeel-consent-seen-${linkId}-${CONSENT_TEXT_VERSION}`;

export function isConsentPromptDismissed(linkId: string): boolean {
  try {
    const value =
      Platform.OS === "web"
        ? globalThis.localStorage?.getItem(dismissKey(linkId))
        : SecureStore.getItem(dismissKey(linkId));
    return value === "1";
  } catch {
    return false;
  }
}

export async function dismissConsentPrompt(linkId: string) {
  try {
    if (Platform.OS === "web") globalThis.localStorage?.setItem(dismissKey(linkId), "1");
    else await SecureStore.setItemAsync(dismissKey(linkId), "1");
  } catch {
    // Best effort: the prompt still closes for the current session.
  }
}

/**
 * Full-screen onboarding consent shown once when a worker first links with a
 * sponsor (annex C). Presents the sponsor, consent disclosure, background
 * location note, and links to the terms and privacy policy before any OS prompt.
 */
export function FirstLinkConsentScreen({
  consent,
  onAgreed,
  onDismiss,
}: {
  consent: ConsentResponse;
  onAgreed: () => Promise<void>;
  onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const sponsor = consent.sponsorName ?? "";
  const linkId = consent.linkId;

  // No valid consent now, but the phone may still be sharing under an older text.
  useEffect(() => {
    void syncSharing(false);
  }, []);

  async function agree() {
    if (!linkId) return;
    setBusy(true);
    try {
      await giveConsentAndStart(linkId);
      await onAgreed();
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen top>
      <View style={styles.header}>
        <Logo size={64} />
      </View>
      <View style={{ gap: spacing.xs }}>
        <Text style={styles.title}>{t.location.consentTitle}</Text>
      </View>
      <Card>
        <View style={{ marginHorizontal: -spacing.md, marginVertical: -spacing.sm }}>
          <ListItem
            leading={<Avatar name={sponsor} />}
            title={sponsor}
            subtitle={t.links.mySponsor}
          />
        </View>
      </Card>
      <Card>
        <Body>{format(t.location.consentBody, { sponsor })}</Body>
        {/* Google Play's prominent disclosure for background location must say
            "location" and "when the app is closed"; shown before the permission. */}
        <Body bold>{t.location.backgroundNote}</Body>
        <View style={styles.links}>
          {(["terms", "privacy"] as const).map((page) => (
            <Text
              key={page}
              accessibilityRole="link"
              style={styles.link}
              onPress={() => openLegal(page)}
            >
              {t.settings[page]}
            </Text>
          ))}
        </View>
      </Card>
      <View style={{ gap: spacing.sm }}>
        <Button icon="check" label={t.location.agree} onPress={() => void agree()} busy={busy} />
        <Button label={t.location.notNow} kind="secondary" disabled={busy} onPress={onDismiss} />
      </View>
    </Screen>
  );
}

/**
 * Keeps the phone's background location task in step with the server's consent.
 * Shows nothing while sharing works (Android keeps its own notification), only
 * a card when she agreed but the phone is not sharing: the permission was
 * refused, or the app was installed again.
 */
export function LocationSync({ state }: { state: ConsentResponse["state"] }) {
  const [phoneOn, setPhoneOn] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void syncSharing(state === "granted")
      .then(isSharingOnPhone)
      .then(setPhoneOn);
  }, [state]);

  async function resume() {
    setBusy(true);
    try {
      await resumeSharing();
      setPhoneOn(await isSharingOnPhone());
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  if (state !== "granted" || phoneOn) return null;
  return (
    <Card>
      {/* Play's prominent disclosure comes before every permission prompt. */}
      <Body bold>{t.location.backgroundNote}</Body>
      <Muted>{t.location.permissionNeeded}</Muted>
      <Button label={t.location.start} onPress={() => void resume()} busy={busy} />
      <Button
        icon="settings"
        label={t.location.openSettings}
        kind="secondary"
        onPress={() => void Linking.openSettings()}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", paddingTop: spacing.xl, paddingBottom: spacing.sm },
  title: {
    fontFamily: fonts.bold,
    fontSize: 26,
    color: colors.text,
    textAlign: "center",
  },
  links: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  link: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: "underline",
    textAlign: start,
  },
});
