import { ADMIN_LOCALES, LOCALE_NAMES, LOCALES } from "@kafeel/i18n";
import { colors } from "@kafeel/ui";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Text } from "react-native";
import { authClient, useSession } from "../lib/auth";
import { showMessage } from "../lib/dialog";
import { locale, setLocale, t } from "../lib/i18n";
import { stopSharingOnPhone } from "../lib/location-sharing";
import { unregisterPush } from "../lib/push";
import { stopScreenShare } from "../lib/screen-share";
import { variant } from "../lib/variant";
import { Body, Button, Card, Muted, Row, Screen, Title } from "./ui";

/** Language and sign-out, shared by all three apps. The language is also saved on the account for chat translation. */
export function SettingsScreen({ children }: { children?: ReactNode } = {}) {
  const { data: session } = useSession();
  async function choose(next: (typeof LOCALES)[number]) {
    // Save on the account first: chat translation reads it there. If that fails
    // (offline, expired session) keep the current language and say so.
    const result = await authClient.updateUser({ locale: next }).catch(() => null);
    if (!result || result.error) return showMessage(t.common.error);
    await setLocale(next);
  }

  async function signOut() {
    // No location leaves the phone once nobody is signed in on it.
    await stopSharingOnPhone().catch(() => undefined);
    await stopScreenShare().catch(() => undefined);
    await unregisterPush().catch(() => undefined);
    await authClient.signOut();
  }

  return (
    <Screen>
      {session && !session.user.emailVerified ? (
        <Card onPress={() => router.push("/verify-email")}>
          <Body bold>{t.verify.banner}</Body>
          <Muted>{t.verify.title}</Muted>
        </Card>
      ) : null}
      <Title>{t.settings.language}</Title>
      {(variant === "admin" ? ADMIN_LOCALES : LOCALES).map((l) => (
        <Card key={l} onPress={() => void choose(l)}>
          <Row>
            <Body bold={l === locale}>{LOCALE_NAMES[l]}</Body>
            {l === locale ? <Text style={{ color: colors.primary, fontSize: 18 }}>✓</Text> : null}
          </Row>
        </Card>
      ))}
      {children}
      <Button label={t.auth.signOut} kind="secondary" onPress={() => void signOut()} />
    </Screen>
  );
}
