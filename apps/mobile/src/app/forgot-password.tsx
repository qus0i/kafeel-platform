import { router } from "expo-router";
import { useState } from "react";
import { AuthScreen, Button, Field, FormMessage, Notice } from "../components/ui";
import { authClient } from "../lib/auth";
import { showMessage } from "../lib/dialog";
import { t } from "../lib/i18n";
import { useHoldUpdates } from "../lib/updates";

/**
 * Forgotten password: the email gets a 6-digit code (Resend), then the code
 * and a new password. All sessions of the account end when it changes.
 */
export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Going to the mail app for the code and back must not lose this page.
  useHoldUpdates(busy || sent);
  const [error, setError] = useState<string | null>(null);

  async function run(step: () => Promise<{ error: { status?: number } | null }>, then: () => void) {
    setBusy(true);
    setError(null);
    try {
      const res = await step();
      if (res.error) {
        setError(
          res.error.status === 429
            ? t.auth.tooManyAttempts
            : sent
              ? t.reset.invalidCode
              : t.common.error,
        );
        return;
      }
      then();
    } catch {
      setError(t.common.offline);
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    run(
      () => authClient.emailOtp.requestPasswordReset({ email: email.trim() }),
      () => setSent(true),
    );

  const save = () =>
    run(
      () => authClient.emailOtp.resetPassword({ email: email.trim(), otp: code.trim(), password }),
      () => {
        showMessage(t.reset.done);
        router.replace("/sign-in");
      },
    );

  return (
    <AuthScreen
      title={t.reset.title}
      subtitle={sent ? undefined : t.reset.help}
      footer={
        <Button label={t.common.back} kind="ghost" onPress={() => router.replace("/sign-in")} />
      }
    >
      {sent ? (
        <>
          <Notice icon="mail">{t.reset.sent}</Notice>
          <Field
            label={t.reset.code}
            icon="key"
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            maxLength={6}
          />
          <Field
            label={t.reset.newPassword}
            icon="key"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="new-password"
            placeholder={t.signUp.passwordHint}
          />
          {error ? <FormMessage>{error}</FormMessage> : null}
          <Button
            label={t.reset.save}
            onPress={() => void save()}
            busy={busy}
            disabled={code.trim().length !== 6 || password.length < 8}
          />
          <Button label={t.verify.send} kind="ghost" onPress={() => void send()} />
        </>
      ) : (
        <>
          <Field
            label={t.auth.email}
            icon="mail"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            inputMode="email"
          />
          {error ? <FormMessage>{error}</FormMessage> : null}
          <Button
            label={t.reset.send}
            onPress={() => void send()}
            busy={busy}
            disabled={!email.includes("@")}
          />
        </>
      )}
    </AuthScreen>
  );
}
