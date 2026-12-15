import { invitationPreviewSchema, inviteCodeSchema } from "@kafeel/shared";
import { spacing } from "@kafeel/ui";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { AccountForm } from "../components/account-form";
import { SocialButtons } from "../components/social-buttons";
import { AuthScreen, Avatar, Button, Field, ListItem } from "../components/ui";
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
    <AuthScreen
      title={t.join.title}
      subtitle={checked ? undefined : t.join.codeHint}
      footer={
        <>
          {checked ? <SocialButtons signUp inviteCode={checked.code} /> : null}
          <Button
            label={t.signUp.haveAccount}
            kind="ghost"
            onPress={() => router.replace("/sign-in")}
          />
        </>
      }
    >
      {checked ? (
        <>
          <View style={{ marginHorizontal: -spacing.lg, marginTop: -spacing.sm }}>
            <ListItem
              leading={<Avatar name={checked.sponsorName} size={44} />}
              title={format(t.join.invitedBy, { name: checked.sponsorName })}
              subtitle={checked.code}
            />
          </View>
          <AccountForm inviteCode={checked.code} onDone={() => router.replace("/")} />
        </>
      ) : (
        <>
          <Field
            label={t.join.code}
            icon="ticket"
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={8}
            placeholder="ABCD2345"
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
    </AuthScreen>
  );
}
