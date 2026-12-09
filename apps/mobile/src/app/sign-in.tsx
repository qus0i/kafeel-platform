import { spacing } from "@kafeel/ui";
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Button, Field, Muted, Screen, Title } from "../components/ui";
import { authClient, signInErrorKey, useSession } from "../lib/auth";
import { t } from "../lib/i18n";
import { variant } from "../lib/variant";

/**
 * Email + password sign-in for all three apps. An account whose role does not
 * match this app (e.g. a sponsor in the admin app) is signed straight out.
 * Sponsors create accounts in sign-up.tsx, workers with an invitation code in join.tsx.
 */
export default function SignIn() {
  const { data: session } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session?.user.role === variant) return <Redirect href="/" />;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await authClient.signIn.email({ email: email.trim(), password });
      if (res.error) {
        const key = signInErrorKey(res.error);
        setError(key ? t.auth[key] : t.common.error);
        return;
      }
      if (res.data.user.role !== variant) {
        await authClient.signOut();
        setError(t.auth.wrongApp);
        return;
      }
      router.replace("/");
    } catch {
      setError(t.common.offline);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={{ gap: spacing.lg, paddingTop: spacing.xl * 2 }}>
        <Title>{t.app[variant]}</Title>
        <Field
          label={t.auth.email}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          inputMode="email"
        />
        <Field
          label={t.auth.password}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          onSubmitEditing={() => void submit()}
        />
        {error ? <Muted>{error}</Muted> : null}
        <Button
          label={t.auth.signIn}
          onPress={() => void submit()}
          busy={busy}
          disabled={!email.trim() || !password}
        />
        {variant === "sponsor" ? (
          <Button
            label={t.signUp.noAccount}
            kind="secondary"
            onPress={() => router.push("/sign-up")}
          />
        ) : null}
        {variant === "worker" ? (
          <Button label={t.join.haveCode} kind="secondary" onPress={() => router.push("/join")} />
        ) : null}
      </View>
    </Screen>
  );
}
