import {
  billingStatusSchema,
  invitationListResponseSchema,
  myLinksResponseSchema,
} from "@kafeel/shared";
import { colors, fonts, spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HomeHeader } from "../../components/home-header";
import { SubscriptionCard } from "../../components/subscription-card";
import {
  ActionTile,
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorView,
  Heading,
  ListGroup,
  ListItem,
  Loading,
} from "../../components/ui";
import { api, apiVoid } from "../../lib/api";
import { useSession } from "../../lib/auth";
import { format, formatDate, rtl, t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

/**
 * Sponsor home: greeting, subscription, each linked worker with shortcuts
 * (chat, location, salaries, screen), pending invitations, invite button.
 * Without an active subscription only the subscription card is shown
 * (the API locks every other sponsor feature).
 */
export default function SponsorHome() {
  const { data: session } = useSession();
  const data = useQuery(async () => {
    const [billing, links, invitations] = await Promise.all([
      api("/v1/billing/me", billingStatusSchema),
      api("/v1/links", myLinksResponseSchema),
      api("/v1/links/invitations", invitationListResponseSchema),
    ]);
    return { billing, links: links.links, invitations: invitations.invitations };
  });

  if (data.status === "loading") return <Loading />;
  if (data.status === "error") return <ErrorView onRetry={() => void data.reload()} />;
  const { billing, links, invitations } = data.data;
  const locked = billing.status !== "active";

  async function revoke(id: string) {
    await apiVoid(`/v1/links/invitations/${id}`, { method: "DELETE" }).catch(() => undefined);
    await data.reload();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.md + 4,
          gap: spacing.md,
          paddingBottom: spacing.xl * 1.5,
          direction: rtl ? "rtl" : "ltr",
        }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void data.reload()} />}
      >
        <HomeHeader
          name={session?.user.name ?? ""}
          onSettings={() => router.push("/sponsor/settings")}
        />
        <SubscriptionCard status={billing} onChanged={() => void data.reload()} />
        {locked ? null : (
          <>
            <Heading>{t.links.myWorkers}</Heading>
            {links.length === 0 ? (
              <EmptyState
                icon="users"
                title={t.links.noWorkers}
                action={
                  <Button
                    icon="plus"
                    label={t.links.invite}
                    onPress={() => router.push("/sponsor/invite")}
                  />
                }
              />
            ) : (
              links.map((l) => (
                <Card key={l.id}>
                  <ListItemFlat
                    name={l.other.name}
                    since={format(t.links.linkedSince, { date: formatDate(l.linkedAt) })}
                    onPress={() =>
                      router.push({ pathname: "/sponsor/workers/[id]", params: { id: l.other.id } })
                    }
                  />
                  <View style={{ flexDirection: "row", marginTop: spacing.xs }}>
                    <ActionTile
                      icon="chat"
                      label={t.chat.open}
                      onPress={() => router.push(`/sponsor/chat/${l.other.id}`)}
                    />
                    <ActionTile
                      icon="pin"
                      label={t.location.title}
                      onPress={() =>
                        router.push({
                          pathname: "/sponsor/workers/[id]",
                          params: { id: l.other.id },
                        })
                      }
                    />
                    <ActionTile
                      icon="money"
                      label={t.salary.add}
                      onPress={() => router.push(`/sponsor/salary/${l.other.id}`)}
                    />
                    <ActionTile
                      icon="screen"
                      label={t.screen.title}
                      onPress={() => router.push(`/sponsor/screen/${l.other.id}`)}
                    />
                  </View>
                </Card>
              ))
            )}

            {links.length > 0 ? (
              <Button
                icon="plus"
                label={t.links.invite}
                kind="secondary"
                onPress={() => router.push("/sponsor/invite")}
              />
            ) : null}

            {invitations.length > 0 ? <Heading>{t.links.pending}</Heading> : null}
            {invitations.length > 0 ? (
              <ListGroup>
                {invitations.map((inv) => (
                  <ListItem
                    key={inv.id}
                    icon="ticket"
                    title={inv.code}
                    subtitle={formatDate(inv.expiresAt)}
                    trailing={
                      <Text
                        accessibilityRole="button"
                        onPress={() => void revoke(inv.id)}
                        style={{ fontFamily: fonts.semibold, color: colors.danger, padding: 4 }}
                      >
                        {t.links.revoke}
                      </Text>
                    }
                  />
                ))}
              </ListGroup>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ListItemFlat({
  name,
  since,
  onPress,
}: {
  name: string;
  since: string;
  onPress: () => void;
}) {
  return (
    <View style={{ marginHorizontal: -spacing.md, marginTop: -spacing.sm }}>
      <ListItem leading={<Avatar name={name} />} title={name} subtitle={since} onPress={onPress} />
    </View>
  );
}
