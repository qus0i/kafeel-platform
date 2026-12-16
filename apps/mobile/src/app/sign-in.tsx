import { Redirect, router } from "expo-router";
import { useState } from "react";
import { SocialButtons } from "../components/social-buttons";
import { AuthScreen, Button, Field, FormMessage } from "../components/ui";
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
      // Admin with the authenticator app: the password was right, the code comes next.
      if ("twoFactorRedirect" in res.data && res.data.twoFactorRedirect) {
        setPassword("");
        router.push("/two-factor");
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
    <AuthScreen
      title={t.home.welcome}
      subtitle={t.auth.signInHint}
      footer={
        <>
          <SocialButtons signUp={false} />
          {variant === "sponsor" ? (
            <Button
              label={t.signUp.noAccount}
              kind="ghost"
              onPress={() => router.push("/sign-up")}
            />
          ) : null}
          {variant === "worker" ? (
            <Button label={t.join.haveCode} kind="ghost" onPress={() => router.push("/join")} />
          ) : null}
        </>
      }
    >
      <Field
        label={t.auth.identifier}
        icon="user"
        value={login}
        onChangeText={setLogin}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        keyboardType="email-address"
      />
      <Field
        label={t.auth.password}
        icon="key"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        onSubmitEditing={() => void submit()}
      />
      {error ? <FormMessage>{error}</FormMessage> : null}
      <Button
        label={t.auth.signIn}
        onPress={() => void submit()}
        busy={busy}
        disabled={!login.trim() || !password}
      />
      <Button
        label={t.auth.forgotPassword}
        kind="ghost"
        onPress={() => router.push("/forgot-password")}
      />
    </AuthScreen>
  );
}
