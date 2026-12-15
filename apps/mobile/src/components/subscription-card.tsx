import { type BillingStatus, checkoutResponseSchema, formatMinor } from "@kafeel/shared";
import { colors } from "@kafeel/ui";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Linking, Platform, Text } from "react-native";
import { API_URL, api } from "../lib/api";
import { showMessage } from "../lib/dialog";
import { format, formatDate, locale, t } from "../lib/i18n";
import { useStoreSubscription } from "../lib/store-billing";
import { Body, Button, Card, Muted, Row } from "./ui";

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

  if (store.available) {
    const storeName = Platform.OS === "ios" ? "App Store" : "Google Play";
    return (
      <Card>
        <Body bold>
          {s.status === "active"
            ? t.billing.active
            : s.status === "expired"
              ? t.billing.expired
              : t.billing.none}
        </Body>
        {s.status === "active" && s.endsAt ? (
          <Muted>{format(t.billing.until, { date: formatDate(s.endsAt) })}</Muted>
        ) : null}
        {/* Apple 3.1.2: title, length and price, how it renews and how to cancel. */}
        {store.price ? (
          <Muted>{format(t.billing.storeTerms, { price: store.price, store: storeName })}</Muted>
        ) : null}
        {store.error ? <Muted>{t.billing.storeError}</Muted> : null}
        {s.managedBy ? (
          <Button label={t.billing.manage} kind="secondary" onPress={() => void store.manage()} />
        ) : (
          <Button
            label={s.status === "active" ? t.billing.renew : t.billing.subscribe}
            busy={store.busy}
            onPress={() => void store.subscribe()}
          />
        )}
        <Button
          label={t.billing.restore}
          kind="secondary"
          busy={store.busy}
          onPress={() => void store.restore()}
        />
        <Row>
          {(["privacy", "terms"] as const).map((page) => (
            <Text
              key={page}
              accessibilityRole="link"
              style={{ color: colors.primary, textDecorationLine: "underline" }}
              onPress={() =>
                void Linking.openURL(`${API_URL}/legal/${page}${locale === "ar" ? "" : "?lang=en"}`)
              }
            >
              {t.settings[page]}
            </Text>
          ))}
        </Row>
      </Card>
    );
  }

  return (
    <Card>
      <Body bold>
        {s.status === "active"
          ? t.billing.active
          : s.status === "expired"
            ? t.billing.expired
            : t.billing.none}
      </Body>
      {s.status === "active" && s.endsAt ? (
        <Muted>{format(t.billing.until, { date: formatDate(s.endsAt) })}</Muted>
      ) : null}
      {s.plan ? (
        <Muted>
          {format(t.billing.price, {
            amount: formatMinor(s.plan.priceMinor, s.plan.currency),
            currency: s.plan.currency,
            days: String(s.plan.durationDays),
          })}
        </Muted>
      ) : null}
      {s.canPay ? (
        <Button
          label={s.status === "active" ? t.billing.renew : t.billing.subscribe}
          kind={s.status === "active" ? "secondary" : "primary"}
          busy={busy}
          onPress={() => void pay()}
        />
      ) : null}
    </Card>
  );
}
