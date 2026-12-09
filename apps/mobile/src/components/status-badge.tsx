import type { AdminSponsor } from "@kafeel/shared";
import { View } from "react-native";
import { t } from "../lib/i18n";
import { Badge } from "./ui";

export function SponsorBadges({
  sponsor,
}: {
  sponsor: Pick<AdminSponsor, "subscription" | "suspended">;
}) {
  const s = sponsor.subscription.status;
  return (
    <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
      <Badge
        label={t.admin.status[s]}
        tone={s === "active" ? "ok" : s === "expired" ? "warn" : "muted"}
      />
      {sponsor.suspended ? <Badge label={t.admin.status.suspended} tone="danger" /> : null}
    </View>
  );
}
