import { spacing } from "@kafeel/ui";
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { SocialButtons } from "../components/social-buttons";
import { Button, Field, Muted, Screen, Title } from "../components/ui";
import { authClient, signInErrorKey, useSession } from "../lib/auth";
import { t } from "../lib/i18n";
import { roleFitsApp, variant } from "../lib/variant";

/**
 * Email or username + password for all three apps, plus Google/Apple for the
 * sponsor and worker apps (existing accounts only). An account whose role does not
 * match this app (e.g. a sponsor in the admin app) is signed straight out.
 * Sponsors create accounts in sign-up.tsx, workers with an invitation code in join.tsx.
 */
export default function SignIn() {
  const { data: session } = useSession();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (roleFitsApp(session?.user.role)) return <Redirect href="/" />;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const id = login.trim();
      const res = id.includes("@")
        ? await authClient.signIn.email({ email: id, password })
        : await authClient.signIn.username({ username: id, password });
      if (res.error) {
        const key = signInErrorKey(res.error);
        setError(key ? t.auth[key] : t.common.error);
        return;
      }
      if (!roleFitsApp(res.data.user.role)) {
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
          label={t.auth.identifier}
          value={login}
          onChangeText={setLogin}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          keyboardType="email-address"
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
          disabled={!login.trim() || !password}
        />
        <Button
          label={t.auth.forgotPassword}
          kind="secondary"
          onPress={() => router.push("/forgot-password")}
        />
        <SocialButtons signUp={false} />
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
