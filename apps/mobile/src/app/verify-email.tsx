import { spacing } from "@kafeel/ui";
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Button, Field, Muted, Screen, Title } from "../components/ui";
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
    <Screen>
      <View style={{ gap: spacing.lg, paddingTop: spacing.xl * 2 }}>
        <Title>{t.verify.title}</Title>
        <Muted>{format(t.verify.help, { email })}</Muted>
        <Field
          label={t.reset.code}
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
        <Button label={t.verify.send} kind="secondary" onPress={() => void resend()} />
        <Button label={t.common.back} kind="secondary" onPress={() => router.back()} />
      </View>
    </Screen>
  );
}
