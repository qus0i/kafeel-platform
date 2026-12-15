import { ADMIN_LOCALES, LOCALE_NAMES, LOCALES } from "@kafeel/i18n";
import { colors } from "@kafeel/ui";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Linking, Text } from "react-native";
import { API_URL, apiVoid } from "../lib/api";
import { authClient, useSession } from "../lib/auth";
import { confirmDestructive, showMessage } from "../lib/dialog";
import { locale, setLocale, t } from "../lib/i18n";
import { stopSharingOnPhone } from "../lib/location-sharing";
import { unregisterPush } from "../lib/push";
import { stopScreenShare } from "../lib/screen-share";
import { appleCodeForDeletion } from "../lib/social-sign-in";
import { Body, Button, Card, Muted, Row, Screen, Title } from "./ui";

/** Language and sign-out, shared by all three apps. The language is also saved on the account for chat translation. */
export function SettingsScreen({ children }: { children?: ReactNode } = {}) {
  const { data: session } = useSession();
  // Admins use the sponsor app; their screens are Arabic and English only (annex A-2).
  const isAdmin = session?.user.role === "admin";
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

  // Store rule (Apple 5.1.1(v), Google Play): users can delete their account in the app.
  async function deleteAccount() {
    try {
      await stopSharingOnPhone().catch(() => undefined);
      await stopScreenShare().catch(() => undefined);
      await unregisterPush().catch(() => undefined);
      // Apple's rule: an account made with Sign in with Apple has its Apple
      // tokens revoked on deletion; this asks Apple for a fresh code to do that.
      const appleAuthorizationCode = await appleCodeForDeletion();
      await apiVoid("/v1/account", {
        method: "DELETE",
        body: { confirm: true, ...(appleAuthorizationCode ? { appleAuthorizationCode } : {}) },
      });
    } catch {
      return showMessage(t.common.error);
    }
    // The server already removed the session; this clears it on the phone.
    await authClient.signOut().catch(() => undefined);
    showMessage(t.settings.accountDeleted);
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
      {(isAdmin ? ADMIN_LOCALES : LOCALES).map((l) => (
        <Card key={l} onPress={() => void choose(l)}>
          <Row>
            <Body bold={l === locale}>{LOCALE_NAMES[l]}</Body>
            {l === locale ? <Text style={{ color: colors.primary, fontSize: 18 }}>✓</Text> : null}
          </Row>
        </Card>
      ))}
      {children}
      {isAdmin ? null : (
        <Row>
          {(["privacy", "terms"] as const).map((page) => (
            <Text
              key={page}
              accessibilityRole="link"
              style={{ color: colors.primary, textDecorationLine: "underline" }}
              onPress={() =>
                void Linking.openURL(`${API_URL}/legal/${page}${locale === "ar" ? "" : "?lang=en"}`)
              }
            >
              {t.settings[page]}
            </Text>
          ))}
        </Row>
      )}
      <Button label={t.auth.signOut} kind="secondary" onPress={() => void signOut()} />
      {isAdmin ? null : (
        <Button
          label={t.settings.deleteAccount}
          kind="danger"
          onPress={() => confirmDestructive(t.settings.deleteConfirm, () => void deleteAccount())}
        />
      )}
    </Screen>
  );
}
