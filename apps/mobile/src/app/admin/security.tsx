import { colors, fonts, spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { useState } from "react";
import { Linking, Text, View } from "react-native";
import {
  Body,
  Button,
  Card,
  Field,
  FormMessage,
  Heading,
  Muted,
  Notice,
  Screen,
} from "../../components/ui";
import { authClient, useSession } from "../../lib/auth";
import { t } from "../../lib/i18n";

type Step =
  | { kind: "start" }
  | { kind: "app"; uri: string; key: string; backupCodes: string[] }
  | { kind: "backup"; backupCodes: string[] };

/**
 * Admin sign-in security (decision 0002). Admin screens wait until an
 * authenticator app is set up: password, then add Kafeel to the app (a link on
 * this phone, or the key typed by hand), then a first code from the app, then
 * the backup codes, shown once. Once it is on, new backup codes can be made.
 */
export default function SecurityScreen() {
  const { data: session, refetch } = useSession();
  const enabled = session?.user.twoFactorEnabled === true;
  const [step, setStep] = useState<Step>({ kind: "start" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = t.admin.twoFactor;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError(t.common.offline);
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    run(async () => {
      const res = await authClient.twoFactor.enable({ password, method: "totp" });
      if (res.error || res.data.method !== "totp") {
        setError(res.error?.status === 400 ? s.wrongPassword : t.common.error);
        return;
      }
      setPassword("");
      const uri = res.data.totpURI;
      const key = /[?&]secret=([A-Z2-7]+)/i.exec(uri)?.[1] ?? "";
      setStep({ kind: "app", uri, key, backupCodes: res.data.backupCodes });
    });

  const confirm = (backupCodes: string[]) =>
    run(async () => {
      const res = await authClient.twoFactor.verifyTotp({ code: code.trim() });
      if (res.error) {
        setError(res.error.status === 429 ? t.auth.tooManyAttempts : s.wrongCode);
        return;
      }
      setCode("");
      // The admin screens open once the session says it is on.
      await refetch();
      setStep({ kind: "backup", backupCodes });
    });

  const newBackupCodes = () =>
    run(async () => {
      const res = await authClient.twoFactor.generateBackupCodes({ password });
      if (res.error) {
        setError(res.error.status === 400 ? s.wrongPassword : t.common.error);
        return;
      }
      setPassword("");
      setStep({ kind: "backup", backupCodes: res.data.backupCodes });
    });

  if (step.kind === "backup") {
    return (
      <Screen>
        <Heading>{s.backupTitle}</Heading>
        <Notice tone="warn">{s.backupBody}</Notice>
        <Card>
          {step.backupCodes.map((c) => (
            <Text key={c} selectable style={mono}>
              {c}
            </Text>
          ))}
        </Card>
        <Button label={s.done} onPress={() => router.replace("/admin")} />
      </Screen>
    );
  }

  if (step.kind === "app") {
    return (
      <Screen>
        <Body>{s.appStep}</Body>
        <Button
          label={s.openApp}
          icon="shield"
          kind="secondary"
          onPress={() => void Linking.openURL(step.uri).catch(() => setError(s.noApp))}
        />
        <Card>
          <Muted>{s.key}</Muted>
          <Text selectable style={mono}>
            {step.key.replace(/(.{4})/g, "$1 ").trim()}
          </Text>
        </Card>
        <Body>{s.enterCode}</Body>
        <Field
          label={s.code}
          icon="key"
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
        />
        {error ? <FormMessage>{error}</FormMessage> : null}
        <Button
          label={s.verify}
          onPress={() => void confirm(step.backupCodes)}
          busy={busy}
          disabled={code.trim().length !== 6}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      {enabled ? <Notice tone="ok">{s.on}</Notice> : <Notice>{s.intro}</Notice>}
      <Card>
        <Muted>{enabled ? s.newBackupHint : s.passwordHint}</Muted>
        <Field
          label={t.auth.password}
          icon="key"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
        />
      </Card>
      {error ? <FormMessage>{error}</FormMessage> : null}
      <View style={{ gap: spacing.sm }}>
        <Button
          label={enabled ? s.newBackupCodes : s.start}
          onPress={() => void (enabled ? newBackupCodes() : start())}
          busy={busy}
          disabled={!password}
        />
      </View>
    </Screen>
  );
}

const mono = {
  fontFamily: fonts.semibold,
  fontSize: 18,
  letterSpacing: 1,
  color: colors.text,
  textAlign: "center" as const,
  writingDirection: "ltr" as const,
  paddingVertical: 2,
};
