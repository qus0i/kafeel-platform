import {
  inviteCodeSchema,
  linkResponseSchema,
  myLinksResponseSchema,
  salaryListResponseSchema,
} from "@kafeel/shared";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { LocationConsentSection } from "../../components/location-consent";
import { SalaryList } from "../../components/salary-list";
import { ScreenRequestSection } from "../../components/screen-request";
import {
  Body,
  Button,
  Card,
  ErrorView,
  Field,
  Loading,
  Muted,
  Screen,
  Title,
} from "../../components/ui";
import { ApiError, api, apiVoid } from "../../lib/api";
import { confirmDestructive, showMessage } from "../../lib/dialog";
import { format, formatDate, t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

/** Worker home: her sponsor, or a field for a new invitation code. */
export default function WorkerHome() {
  const links = useQuery(async () => (await api("/v1/links", myLinksResponseSchema)).links);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const settings = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Text
            onPress={() => router.push("/worker/settings")}
            style={{ fontSize: 22, paddingHorizontal: 8 }}
          >
            ⚙︎
          </Text>
        ),
      }}
    />
  );

  if (links.status === "loading") return <Loading />;
  if (links.status === "error") return <ErrorView onRetry={() => void links.reload()} />;
  const link = links.data[0];

  async function accept() {
    const parsed = inviteCodeSchema.safeParse(code);
    if (!parsed.success) return setError(t.join.invalidCode);
    setBusy(true);
    setError(null);
    try {
      await api("/v1/links/accept", linkResponseSchema, {
        method: "POST",
        body: { code: parsed.data },
      });
      setCode("");
      await links.reload();
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === "already_linked"
          ? t.links.alreadyLinked
          : t.join.invalidCode,
      );
    } finally {
      setBusy(false);
    }
  }

  async function unlink(linkId: string) {
    try {
      await apiVoid(`/v1/links/${linkId}/end`, { method: "POST" });
    } catch {
      showMessage(t.common.error);
    } finally {
      // Also refresh on failure: the sponsor may already have ended the link.
      await links.reload();
    }
  }

  return (
    <Screen>
      {settings}
      {link ? (
        <>
          <Title>{t.links.mySponsor}</Title>
          <Card>
            <Body bold>{link.other.name}</Body>
            <Muted>{format(t.links.linkedSince, { date: formatDate(link.linkedAt) })}</Muted>
          </Card>
          <ScreenRequestSection key={`screen-${link.id}`} />
          <Button label={t.chat.open} onPress={() => router.push("/worker/chat")} />
          <LocationConsentSection key={link.id} />
          <WorkerSalaries key={`salary-${link.id}`} />
          <Button
            label={t.links.unlink}
            kind="secondary"
            onPress={() => confirmDestructive(t.links.unlinkConfirm, () => void unlink(link.id))}
          />
        </>
      ) : (
        <>
          <Muted>{t.links.notLinked}</Muted>
          <Field
            label={t.join.code}
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={8}
            error={error}
          />
          <Button
            label={t.join.accept}
            onPress={() => void accept()}
            busy={busy}
            disabled={code.length < 8}
          />
        </>
      )}
    </Screen>
  );
}

function WorkerSalaries() {
  const salaries = useQuery(
    async () => (await api("/v1/salary/mine", salaryListResponseSchema)).records,
  );
  if (salaries.status !== "ok") return null;
  return (
    <>
      <Title>{t.salary.worker}</Title>
      <SalaryList records={salaries.data} />
    </>
  );
}
