import { invitationPreviewSchema, inviteCodeSchema } from "@kafeel/shared";
import { spacing } from "@kafeel/ui";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { AccountForm } from "../components/account-form";
import { SocialButtons } from "../components/social-buttons";
import { Body, Button, Card, Field, Muted, Screen, Title } from "../components/ui";
import { api } from "../lib/api";
import { format, t } from "../lib/i18n";
import { variant } from "../lib/variant";

/**
 * Worker sign-up: the invitation code first (also from a link such as
 * kafeel-worker://join?code=ABCD2345), then the sponsor's name, then the account.
 */
export default function Join() {
  const params = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState(params.code ?? "");
  const [checked, setChecked] = useState<{ code: string; sponsorName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(raw: string) {
    const parsed = inviteCodeSchema.safeParse(raw);
    if (!parsed.success) {
      setError(t.join.invalidCode);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const preview = await api(
        `/v1/links/invitations/${parsed.data}/preview`,
        invitationPreviewSchema,
      );
      setChecked({ code: parsed.data, sponsorName: preview.sponsorName });
    } catch {
      setError(t.join.invalidCode);
    } finally {
      setBusy(false);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: only for a code that arrived in the link
  useEffect(() => {
    if (params.code) void check(params.code);
  }, [params.code]);

  if (variant !== "worker") return <Redirect href="/sign-in" />;

  return (
    <Screen>
      <View style={{ gap: spacing.lg, paddingTop: spacing.xl * 2 }}>
        <Title>{t.join.title}</Title>
        {checked ? (
          <>
            <Card>
              <Body bold>{format(t.join.invitedBy, { name: checked.sponsorName })}</Body>
              <Muted>{checked.code}</Muted>
            </Card>
            <AccountForm inviteCode={checked.code} onDone={() => router.replace("/")} />
            <SocialButtons signUp inviteCode={checked.code} />
          </>
        ) : (
          <>
            <Field
              label={t.join.code}
              value={code}
              onChangeText={(v) => setCode(v.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={8}
              placeholder={t.join.codeHint}
              error={error}
            />
            <Button
              label={t.join.check}
              onPress={() => void check(code)}
              busy={busy}
              disabled={code.trim().length < 8}
            />
          </>
        )}
        <Button
          label={t.signUp.haveAccount}
          kind="secondary"
          onPress={() => router.replace("/sign-in")}
        />
      </View>
    </Screen>
  );
}
