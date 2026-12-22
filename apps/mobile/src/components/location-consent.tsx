import { CONSENT_TEXT_VERSION, type ConsentResponse } from "@kafeel/shared";
import { colors, fonts, spacing } from "@kafeel/ui";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { showMessage } from "../lib/dialog";
import { format, t } from "../lib/i18n";
import { giveConsentAndStart, syncSharing } from "../lib/location-sharing";
import { openLegal } from "./legal-links";
import { Logo } from "./logo";
import { Avatar, Body, Button, Card, ListItem, Screen, start } from "./ui";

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
 * Keeps the phone's background location task in sync with the server's consent
 * state without rendering any banner on the worker home screen. The active
 * status, resume button, and stop button live in Settings; Android keeps its
 * persistent foreground notification visible while sharing is running.
 */
export function LocationSync({ state }: { state: ConsentResponse["state"] }) {
  useEffect(() => {
    void syncSharing(state === "granted");
  }, [state]);
  return null;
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
