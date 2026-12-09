import { invitationListResponseSchema, myLinksResponseSchema } from "@kafeel/shared";
import { fonts, spacing } from "@kafeel/ui";
import { router, Stack } from "expo-router";
import { RefreshControl, ScrollView, Text } from "react-native";
import { SubscriptionCard } from "../../components/subscription-card";
import { Body, Button, Card, ErrorView, Loading, Muted, Row, Title } from "../../components/ui";
import { api, apiVoid } from "../../lib/api";
import { format, formatDate, rtl, t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

/** Sponsor home: linked workers, pending invitations, invite button. */
export default function SponsorHome() {
  const data = useQuery(async () => {
    const [links, invitations] = await Promise.all([
      api("/v1/links", myLinksResponseSchema),
      api("/v1/links/invitations", invitationListResponseSchema),
    ]);
    return { links: links.links, invitations: invitations.invitations };
  });

  const settings = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Text
            onPress={() => router.push("/sponsor/settings")}
            style={{ fontSize: 22, paddingHorizontal: 8 }}
          >
            ⚙︎
          </Text>
        ),
      }}
    />
  );

  if (data.status === "loading") return <Loading />;
  if (data.status === "error") return <ErrorView onRetry={() => void data.reload()} />;
  const { links, invitations } = data.data;

  async function revoke(id: string) {
    await apiVoid(`/v1/links/invitations/${id}`, { method: "DELETE" }).catch(() => undefined);
    await data.reload();
  }

  return (
    <ScrollView
      contentContainerStyle={{
        padding: spacing.md,
        gap: spacing.md,
        direction: rtl ? "rtl" : "ltr",
      }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void data.reload()} />}
    >
      {settings}
      <Title>{t.billing.title}</Title>
      <SubscriptionCard />
      <Title>{t.links.myWorkers}</Title>
      {links.length === 0 ? <Muted>{t.links.noWorkers}</Muted> : null}
      {links.map((l) => (
        <Card
          key={l.id}
          onPress={() =>
            router.push({ pathname: "/sponsor/workers/[id]", params: { id: l.other.id } })
          }
        >
          <Row>
            <Body bold>{l.other.name}</Body>
            <Text style={{ fontSize: 20 }}>›</Text>
          </Row>
          <Muted>{format(t.links.linkedSince, { date: formatDate(l.linkedAt) })}</Muted>
        </Card>
      ))}

      <Button label={t.links.invite} onPress={() => router.push("/sponsor/invite")} />

      {invitations.length > 0 ? <Title>{t.links.pending}</Title> : null}
      {invitations.map((inv) => (
        <Card key={inv.id}>
          <Row>
            <Body bold>{inv.code}</Body>
            <Text
              onPress={() => void revoke(inv.id)}
              style={{ fontFamily: fonts.regular, color: "#DC2626" }}
            >
              {t.links.revoke}
            </Text>
          </Row>
          <Muted>{formatDate(inv.expiresAt)}</Muted>
        </Card>
      ))}
    </ScrollView>
  );
}
