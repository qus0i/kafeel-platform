import { ADMIN_LOCALES, LOCALE_NAMES, LOCALES } from "@kafeel/i18n";
import { billingStatusSchema } from "@kafeel/shared";
import { colors } from "@kafeel/ui";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { api, apiVoid } from "../lib/api";
import { authClient, useSession } from "../lib/auth";
import { confirmDestructive, showMessage } from "../lib/dialog";
import { format, locale, setLocale, t } from "../lib/i18n";
import { stopSharingOnPhone } from "../lib/location-sharing";
import { unregisterPush } from "../lib/push";
import { stopScreenShare } from "../lib/screen-share";
import { appleCodeForDeletion } from "../lib/social-sign-in";
import { checkForUpdates, versionLabel } from "../lib/updates";
import { Icon } from "./icon";
import { openLegal } from "./legal-links";
import { Avatar, Button, Card, Heading, ListGroup, ListItem, Screen } from "./ui";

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

  // Something waiting: the update page opens by itself (UpdateGate).
  async function lookForUpdate() {
    try {
      if (!(await checkForUpdates({ force: true }))) showMessage(t.update.latest);
    } catch {
      showMessage(t.common.offline);
    }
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

  /**
   * Apple's account-deletion guidance: a subscription bought through the store
   * keeps renewing after the account is gone, so say so before confirming.
   */
  async function confirmDelete() {
    let message = t.settings.deleteConfirm;
    if (session?.user.role === "sponsor") {
      const billing = await api("/v1/billing/me", billingStatusSchema).catch(() => null);
      if (billing?.managedBy && billing.status === "active") {
        const store = billing.managedBy === "apple" ? "App Store" : "Google Play";
        message = `${format(t.settings.deleteKeepsSubscription, { store })}\n\n${message}`;
      }
    }
    confirmDestructive(message, () => void deleteAccount());
  }

  return (
    <Screen>
      {session ? (
        <Card>
          <ListItem
            leading={<Avatar name={session.user.name} size={52} />}
            title={session.user.name}
            subtitle={session.user.email}
          />
        </Card>
      ) : null}
      {session && !session.user.emailVerified ? (
        <ListGroup>
          <ListItem
            icon="mail"
            tone="warn"
            title={t.verify.banner}
            subtitle={t.verify.title}
            onPress={() => router.push("/verify-email")}
          />
        </ListGroup>
      ) : null}
      <Heading>{t.settings.language}</Heading>
      <ListGroup>
        {(isAdmin ? ADMIN_LOCALES : LOCALES).map((l) => (
          <ListItem
            key={l}
            title={LOCALE_NAMES[l]}
            onPress={() => void choose(l)}
            trailing={l === locale ? <Icon name="check" color={colors.primary} /> : null}
          />
        ))}
      </ListGroup>
      {children}
      {isAdmin ? null : (
        <ListGroup>
          <ListItem icon="shield" title={t.settings.privacy} onPress={() => openLegal("privacy")} />
          <ListItem icon="doc" title={t.settings.terms} onPress={() => openLegal("terms")} />
        </ListGroup>
      )}
      <ListGroup>
        <ListItem
          icon="info"
          title={t.update.version}
          subtitle={versionLabel}
          onPress={() => void lookForUpdate()}
        />
      </ListGroup>
      <Button
        icon="logout"
        label={t.auth.signOut}
        kind="secondary"
        onPress={() => void signOut()}
      />
      {isAdmin ? null : (
        <Button
          icon="trash"
          label={t.settings.deleteAccount}
          kind="dangerGhost"
          onPress={() => void confirmDelete()}
        />
      )}
    </Screen>
  );
}
