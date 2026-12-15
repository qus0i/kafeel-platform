import { colors, fonts, spacing } from "@kafeel/ui";
import * as AppleAuthentication from "expo-apple-authentication";
import { router } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { t } from "../lib/i18n";
import { type SocialProvider, socialProviders, socialSignIn } from "../lib/social-sign-in";
import { Button, FormMessage } from "./ui";

/** "or" and the Google / Apple buttons under a sign-in or sign-up form. */
export function SocialButtons({ signUp, inviteCode }: { signUp: boolean; inviteCode?: string }) {
  const [busy, setBusy] = useState<SocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const providers = socialProviders();
  if (!providers.length) return null;

  async function go(provider: SocialProvider) {
    setBusy(provider);
    setError(null);
    try {
      const result = await socialSignIn(provider, { signUp, inviteCode });
      if (result === "ok") router.replace("/");
      else if (result === "noAccount") setError(t.auth.noSocialAccount);
      else if (result === "wrongApp") setError(t.auth.wrongApp);
      else if (result === "failed") setError(t.auth.socialFailed);
    } catch {
      setError(t.common.offline);
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
        <Text style={{ fontFamily: fonts.regular, color: colors.textMuted }}>{t.auth.or}</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      </View>
      {providers.map((p) =>
        p === "apple" ? (
          <AppleAuthentication.AppleAuthenticationButton
            key={p}
            buttonType={
              signUp
                ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
                : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
            }
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={16}
            style={{ height: 54 }}
            onPress={() => void go(p)}
          />
        ) : (
          <Button
            key={p}
            label={t.auth.google}
            kind="secondary"
            busy={busy === p}
            disabled={busy !== null}
            onPress={() => void go(p)}
          />
        ),
      )}
      {error ? <FormMessage>{error}</FormMessage> : null}
    </View>
  );
}
