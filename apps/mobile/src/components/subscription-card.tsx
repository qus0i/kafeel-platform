import { type BillingStatus, checkoutResponseSchema, formatMinor } from "@kafeel/shared";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { api } from "../lib/api";
import { showMessage } from "../lib/dialog";
import { format, formatDate, t } from "../lib/i18n";
import { Body, Button, Card, Muted } from "./ui";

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
