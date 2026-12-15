import { type BillingStatus, checkoutResponseSchema, formatMinor } from "@kafeel/shared";
import { colors, fonts, radius, spacing } from "@kafeel/ui";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { showMessage } from "../lib/dialog";
import { format, formatDate, t } from "../lib/i18n";
import { Icon } from "./icon";
import { Button, start } from "./ui";

/**
 * Sponsor home: subscription status and the pay button (annex A-7). Paying
 * opens the gateway's own page; `onChanged` reloads the status afterwards (the
 * home screen also reloads when the app regains focus).
 */
export function SubscriptionCard({
  status: s,
  onChanged,
}: {
  status: BillingStatus;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function pay() {
    setBusy(true);
    try {
      const { url } = await api("/v1/billing/checkout", checkoutResponseSchema, {
        method: "POST",
      });
      await WebBrowser.openBrowserAsync(url);
    } catch {
      showMessage(t.billing.unavailable);
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  const active = s.status === "active";
  return (
    <View style={[styles.card, !active && styles.inactive]}>
      <View style={styles.glow} />
      <View style={styles.head}>
        <View style={[styles.icon, !active && { backgroundColor: colors.primarySoft }]}>
          <Icon
            name={active ? "shield" : "card"}
            color={active ? colors.primaryText : colors.primary}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, !active && { color: colors.text }]}>
            {active
              ? t.billing.active
              : s.status === "expired"
                ? t.billing.expired
                : t.billing.none}
          </Text>
          {active && s.endsAt ? (
            <Text style={styles.sub}>
              {format(t.billing.until, { date: formatDate(s.endsAt) })}
            </Text>
          ) : null}
        </View>
      </View>
      {s.plan ? (
        <Text style={[styles.sub, !active && { color: colors.textMuted }]}>
          {format(t.billing.price, {
            amount: formatMinor(s.plan.priceMinor, s.plan.currency),
            currency: s.plan.currency,
            days: String(s.plan.durationDays),
          })}
        </Text>
      ) : null}
      {s.canPay ? (
        <Button
          label={active ? t.billing.renew : t.billing.subscribe}
          kind={active ? "secondary" : "primary"}
          busy={busy}
          onPress={() => void pay()}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.lg - 4,
    gap: spacing.md,
    overflow: "hidden",
  },
  inactive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  glow: {
    position: "absolute",
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: colors.accent,
    opacity: 0.22,
    top: -70,
    left: -50,
  },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontFamily: fonts.bold, fontSize: 19, color: colors.primaryText, textAlign: start },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: "rgba(255,255,255,0.85)",
    textAlign: start,
  },
});
