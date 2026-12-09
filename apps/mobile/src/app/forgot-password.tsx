import { spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Body, Button, Field, Muted, Screen, Title } from "../components/ui";
import { authClient } from "../lib/auth";
import { showMessage } from "../lib/dialog";
import { t } from "../lib/i18n";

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
    <Screen>
      <View style={{ gap: spacing.lg, paddingTop: spacing.xl * 2 }}>
        <Title>{t.reset.title}</Title>
        {sent ? (
          <>
            <Body>{t.reset.sent}</Body>
            <Field
              label={t.reset.code}
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={6}
            />
            <Field
              label={t.reset.newPassword}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              placeholder={t.signUp.passwordHint}
            />
            {error ? <Muted>{error}</Muted> : null}
            <Button
              label={t.reset.save}
              onPress={() => void save()}
              busy={busy}
              disabled={code.trim().length !== 6 || password.length < 8}
            />
            <Button label={t.verify.send} kind="secondary" onPress={() => void send()} />
          </>
        ) : (
          <>
            <Muted>{t.reset.help}</Muted>
            <Field
              label={t.auth.email}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              inputMode="email"
            />
            {error ? <Muted>{error}</Muted> : null}
            <Button
              label={t.reset.send}
              onPress={() => void send()}
              busy={busy}
              disabled={!email.includes("@")}
            />
          </>
        )}
        <Button label={t.common.back} kind="secondary" onPress={() => router.replace("/sign-in")} />
      </View>
    </Screen>
  );
}
