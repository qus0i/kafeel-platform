import { Redirect, router } from "expo-router";
import { useState } from "react";
import { AuthScreen, Button, Field } from "../components/ui";
import { authClient, useSession } from "../lib/auth";
import { showMessage } from "../lib/dialog";
import { format, t } from "../lib/i18n";

/** Confirms the signed-in user's email with the 6-digit code sent at sign-up (or a new one). */
export default function VerifyEmail() {
  const { data: session, refetch } = useSession();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) return <Redirect href="/sign-in" />;
  const email = session.user.email;

  async function resend() {
    setError(null);
    const res = await authClient.emailOtp
      .sendVerificationOtp({ email, type: "email-verification" })
      .catch(() => null);
    if (!res || res.error)
      setError(res?.error?.status === 429 ? t.auth.tooManyAttempts : t.common.error);
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await authClient.emailOtp.verifyEmail({ email, otp: code.trim() });
      if (res.error) {
        setError(res.error.status === 429 ? t.auth.tooManyAttempts : t.reset.invalidCode);
        return;
      }
      await refetch();
      showMessage(t.verify.done);
      router.back();
    } catch {
      setError(t.common.offline);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScreen
      title={t.verify.title}
      subtitle={format(t.verify.help, { email })}
      footer={<Button label={t.common.back} kind="ghost" onPress={() => router.back()} />}
    >
      <Field
        label={t.reset.code}
        icon="key"
        value={code}
        onChangeText={setCode}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={6}
        error={error}
      />
      <Button
        label={t.verify.confirm}
        onPress={() => void confirm()}
        busy={busy}
        disabled={code.trim().length !== 6}
      />
      <Button label={t.verify.send} kind="ghost" onPress={() => void resend()} />
    </AuthScreen>
  );
}
