import {
  inviteCodeSchema,
  linkResponseSchema,
  myLinksResponseSchema,
  salaryListResponseSchema,
} from "@kafeel/shared";
import { spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { HomeHeader } from "../../components/home-header";
import { LocationConsentSection } from "../../components/location-consent";
import { SalaryList } from "../../components/salary-list";
import { ScreenRequestSection } from "../../components/screen-request";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorView,
  Field,
  Heading,
  ListItem,
  Loading,
  Screen,
} from "../../components/ui";
import { ApiError, api, apiVoid } from "../../lib/api";
import { useSession } from "../../lib/auth";
import { confirmDestructive, showMessage } from "../../lib/dialog";
import { format, formatDate, t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

/** Worker home: her sponsor, or a field for a new invitation code. */
export default function WorkerHome() {
  const links = useQuery(async () => (await api("/v1/links", myLinksResponseSchema)).links);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: session } = useSession();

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
    <Screen top>
      <HomeHeader
        name={session?.user.name ?? ""}
        onSettings={() => router.push("/worker/settings")}
      />
      {link ? (
        <>
          <Card>
            <View style={{ marginHorizontal: -spacing.md, marginTop: -spacing.sm }}>
              <ListItem
                leading={<Avatar name={link.other.name} />}
                title={link.other.name}
                subtitle={`${t.links.mySponsor} · ${format(t.links.linkedSince, { date: formatDate(link.linkedAt) })}`}
              />
            </View>
            <Button icon="chat" label={t.chat.open} onPress={() => router.push("/worker/chat")} />
          </Card>
          <ScreenRequestSection key={`screen-${link.id}`} />
          <LocationConsentSection key={link.id} />
          <WorkerSalaries key={`salary-${link.id}`} />
          <Button
            label={t.links.unlink}
            kind="dangerGhost"
            onPress={() => confirmDestructive(t.links.unlinkConfirm, () => void unlink(link.id))}
          />
        </>
      ) : (
        <EmptyState
          icon="ticket"
          title={t.links.notLinked}
          action={
            <View style={{ gap: spacing.md }}>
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
                label={t.join.accept}
                onPress={() => void accept()}
                busy={busy}
                disabled={code.length < 8}
              />
            </View>
          }
        />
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
      <Heading>{t.salary.worker}</Heading>
      <SalaryList records={salaries.data} />
    </>
  );
}
