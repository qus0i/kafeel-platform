import { Redirect, router } from "expo-router";
import { useState } from "react";
import { AuthScreen, Button, Field, FormMessage } from "../components/ui";
import { authClient, useSession } from "../lib/auth";
import { t } from "../lib/i18n";
import { roleFitsApp } from "../lib/variant";

/**
 * Second sign-in step for admin accounts (sign-in.tsx sends them here after
 * the password): the 6-digit code from the authenticator app, or one of the
 * backup codes. The step lasts 10 minutes, then the password is asked again.
 */
export default function TwoFactor() {
  const { data: session } = useSession();
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (roleFitsApp(session?.user.role)) return <Redirect href="/" />;
  const s = t.admin.twoFactor;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const value = code.trim();
      const res = backup
        ? await authClient.twoFactor.verifyBackupCode({ code: value })
        : await authClient.twoFactor.verifyTotp({ code: value });
      if (res.error) {
        const expired =
          res.error.code === "INVALID_TWO_FACTOR_COOKIE" ||
          res.error.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE";
        setError(
          expired ? s.expired : res.error.status === 429 ? t.auth.tooManyAttempts : s.wrongCode,
        );
        return;
      }
      if (!roleFitsApp(res.data.user.role as string | undefined)) {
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
      title={s.signInTitle}
      subtitle={backup ? s.backupHint : s.signInHint}
      footer={
        <>
          <Button
            label={backup ? s.useApp : s.useBackup}
            kind="ghost"
            onPress={() => {
              setBackup(!backup);
              setCode("");
              setError(null);
            }}
          />
          <Button label={t.common.back} kind="ghost" onPress={() => router.replace("/sign-in")} />
        </>
      }
    >
      <Field
        label={backup ? s.backupCode : s.code}
        icon="shield"
        value={code}
        onChangeText={setCode}
        keyboardType={backup ? "default" : "number-pad"}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={backup ? 32 : 6}
        onSubmitEditing={() => void submit()}
      />
      {error ? <FormMessage>{error}</FormMessage> : null}
      <Button
        label={s.verify}
        onPress={() => void submit()}
        busy={busy}
        disabled={backup ? !code.trim() : code.trim().length !== 6}
      />
    </AuthScreen>
  );
}
