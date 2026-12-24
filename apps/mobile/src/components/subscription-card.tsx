import { type BillingStatus, checkoutResponseSchema, formatMinor } from "@kafeel/shared";
import { colors, fonts, radius, spacing } from "@kafeel/ui";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { showMessage } from "../lib/dialog";
import { format, formatDate, t } from "../lib/i18n";
import { useStoreSubscription } from "../lib/store-billing";
import { useHoldUpdates } from "../lib/updates";
import { storeBuild } from "../lib/variant";
import { Icon } from "./icon";
import { openLegal } from "./legal-links";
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
  // In the store apps the subscription is bought through Apple / Google
  // (decision 0005); the web gateway button is only for test builds.
  const store = useStoreSubscription(s, onChanged);
  useHoldUpdates(busy || store.busy);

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
  const storeName = Platform.OS === "ios" ? "App Store" : "Google Play";
  // A store build sells only through App Store / Google Play (Apple 3.1.1,
  // Play payments policy): never the web checkout, even if the server offers one.
  const webCheckout = s.canPay && !storeBuild;
  const subColor = !active && { color: colors.textMuted };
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
      {store.available ? (
        <>
          {/* Apple 3.1.2: title, length and price, how it renews and how to cancel. */}
          {store.price ? (
            <Text style={[styles.sub, subColor]}>
              {format(t.billing.storeTerms, { price: store.price, store: storeName })}
            </Text>
          ) : null}
          {active ? null : <Text style={[styles.sub, subColor]}>{t.billing.includes}</Text>}
          {store.error ? (
            <Text style={[styles.sub, subColor]}>
              {/* No price means the product never loaded: say the store is unavailable. */}
              {store.price ? t.billing.storeError : t.billing.storeUnavailable}
            </Text>
          ) : null}
          {s.managedBy ? (
            <Button label={t.billing.manage} kind="secondary" onPress={() => void store.manage()} />
          ) : (
            <Button
              label={active ? t.billing.renew : t.billing.subscribe}
              kind={active ? "secondary" : "primary"}
              busy={store.busy}
              // Apple 3.1.2: the price and terms above must be shown before buying.
              disabled={!store.price}
              onPress={() => void store.subscribe()}
            />
          )}
          <Button
            label={t.billing.restore}
            kind="secondary"
            busy={store.busy}
            onPress={() => void store.restore()}
          />
          <View style={styles.links}>
            {(["privacy", "terms"] as const).map((page) => (
              <Text
                key={page}
                accessibilityRole="link"
                style={[styles.link, active && { color: colors.primaryText }]}
                onPress={() => openLegal(page)}
              >
                {t.settings[page]}
              </Text>
            ))}
          </View>
        </>
      ) : (
        <>
          {s.plan && webCheckout ? (
            <Text style={[styles.sub, subColor]}>
              {format(t.billing.price, {
                amount: formatMinor(s.plan.priceMinor, s.plan.currency),
                currency: s.plan.currency,
                days: String(s.plan.durationDays),
              })}
            </Text>
          ) : null}
          {webCheckout ? (
            <Button
              label={active ? t.billing.renew : t.billing.subscribe}
              kind={active ? "secondary" : "primary"}
              busy={busy}
              onPress={() => void pay()}
            />
          ) : active ? null : (
            <Text style={[styles.sub, subColor]}>{t.billing.storeUnavailable}</Text>
          )}
        </>
      )}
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
  links: { flexDirection: "row", gap: spacing.md },
  link: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: "underline",
  },
  title: { fontFamily: fonts.bold, fontSize: 19, color: colors.primaryText, textAlign: start },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: "rgba(255,255,255,0.85)",
    textAlign: start,
  },
});
