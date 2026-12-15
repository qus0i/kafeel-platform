import { type AdminSponsor, adminSponsorListSchema, type SubscriptionStatus } from "@kafeel/shared";
import { colors, spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { SponsorBadges } from "../../../components/status-badge";
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorView,
  Field,
  ListItem,
  Loading,
  Muted,
} from "../../../components/ui";
import { api } from "../../../lib/api";
import { format, formatDate, rtl, t } from "../../../lib/i18n";

type Filter = SubscriptionStatus | "all";
const FILTERS: Filter[] = ["all", "active", "expired", "none"];

/** Subscribers with their subscription status (annex A-5). */
export default function SponsorsList() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState<AdminSponsor[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ok" | "error" | "more" | "moreError">("loading");

  // Debounce typing so every keystroke is not a request.
  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);

  // Each search/filter change starts a new generation; replies from older ones are dropped.
  const generation = useRef(0);

  async function load(nextPage: number, replace: boolean) {
    if (replace) generation.current++;
    const gen = generation.current;
    setState(replace ? "loading" : "more");
    try {
      const params = new URLSearchParams({ page: String(nextPage) });
      if (query) params.set("q", query);
      if (filter !== "all") params.set("status", filter);
      const res = await api(`/v1/admin/sponsors?${params}`, adminSponsorListSchema);
      if (gen !== generation.current) return;
      setItems((prev) => (replace ? res.items : [...prev, ...res.items]));
      setPage(res.page);
      setTotal(res.total);
      setState("ok");
    } catch {
      if (gen !== generation.current) return;
      // A failed new search must not leave the old results on screen as if they were current.
      if (replace) setItems([]);
      setState(replace ? "error" : "moreError");
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: reload when the search or filter changes
  useEffect(() => {
    void load(1, true);
  }, [query, filter]);

  return (
    <View style={{ flex: 1, direction: rtl ? "rtl" : "ltr", backgroundColor: colors.background }}>
      <View style={{ padding: spacing.md, gap: spacing.sm }}>
        <Field
          label={t.admin.list.search}
          icon="users"
          value={q}
          onChangeText={setQ}
          autoCapitalize="none"
        />
        <View style={{ flexDirection: "row", gap: spacing.xs, flexWrap: "wrap" }}>
          {FILTERS.map((f) => (
            <Chip
              key={f}
              label={f === "all" ? t.admin.list.all : t.admin.status[f]}
              selected={filter === f}
              onPress={() => setFilter(f)}
            />
          ))}
        </View>
      </View>
      {state === "loading" ? (
        <Loading />
      ) : state === "error" ? (
        <ErrorView onRetry={() => void load(1, true)} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{ padding: spacing.md, paddingTop: 0, gap: spacing.sm }}
          ListEmptyComponent={<EmptyState icon="users" title={t.admin.list.empty} />}
          renderItem={({ item }) => <SponsorRow sponsor={item} />}
          ListFooterComponent={
            items.length < total ? (
              <Button
                label={state === "moreError" ? t.common.retry : t.common.loadMore}
                kind="secondary"
                busy={state === "more"}
                onPress={() => void load(page + 1, false)}
              />
            ) : undefined
          }
        />
      )}
    </View>
  );
}

function SponsorRow({ sponsor }: { sponsor: AdminSponsor }) {
  const { endsAt, status } = sponsor.subscription;
  return (
    <Card
      onPress={() => router.push({ pathname: "/admin/sponsors/[id]", params: { id: sponsor.id } })}
    >
      <View style={{ marginHorizontal: -spacing.md, marginTop: -spacing.sm }}>
        <ListItem
          leading={<Avatar name={sponsor.name} size={44} />}
          title={sponsor.name}
          subtitle={sponsor.email}
          trailing={null}
        />
      </View>
      <SponsorBadges sponsor={sponsor} />
      <Muted>
        {format(t.admin.list.workerCount, { count: sponsor.workerCount })}
        {endsAt
          ? ` · ${format(status === "active" ? t.admin.list.endsAt : t.admin.list.endedAt, { date: formatDate(endsAt) })}`
          : ""}
      </Muted>
    </Card>
  );
}
