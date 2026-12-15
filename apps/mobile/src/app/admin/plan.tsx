import { formatMinor, parseToMinor, planResponseSchema, planSchema } from "@kafeel/shared";
import { useEffect, useState } from "react";
import { z } from "zod";
import {
  Button,
  Card,
  ErrorView,
  Field,
  FormMessage,
  Loading,
  Notice,
  Screen,
} from "../../components/ui";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useQuery } from "../../lib/use-query";

const DEFAULT_CURRENCY = "JOD";
const savedSchema = z.object({ plan: planSchema });

/** Subscription price and duration (annex A-5). Applies to new subscriptions and renewals. */
export default function PlanScreen() {
  const current = useQuery(() => api("/v1/admin/plan", planResponseSchema));
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);
  const [days, setDays] = useState("");
  const [errors, setErrors] = useState<{ price?: string; days?: string }>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const plan = current.status === "ok" ? current.data.plan : null;
  useEffect(() => {
    if (!plan) return;
    setPrice(formatMinor(plan.priceMinor, plan.currency));
    setCurrency(plan.currency);
    setDays(String(plan.durationDays));
  }, [plan]);

  if (current.status === "loading") return <Loading />;
  if (current.status === "error") return <ErrorView onRetry={() => void current.reload()} />;

  async function save() {
    const priceMinor = parseToMinor(price, currency);
    const durationDays = Number(days);
    const next = {
      price: priceMinor === null ? t.admin.planForm.invalidPrice : undefined,
      days:
        Number.isInteger(durationDays) && durationDays >= 1 && durationDays <= 3660
          ? undefined
          : t.admin.planForm.invalidDuration,
    };
    setErrors(next);
    setMessage(null);
    if (next.price || next.days || priceMinor === null) return;

    setBusy(true);
    try {
      await api("/v1/admin/plan", savedSchema, {
        method: "PUT",
        body: { priceMinor, currency, durationDays },
      });
      setMessage(t.common.saved);
    } catch {
      setMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Notice>{t.admin.planForm.intro}</Notice>
      {!plan ? <Notice tone="warn">{t.admin.planForm.notSet}</Notice> : null}
      <Card>
        <Field
          label={`${t.admin.planForm.price} (${currency})`}
          icon="money"
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          error={errors.price}
        />
        <Field
          label={t.admin.planForm.durationDays}
          value={days}
          onChangeText={setDays}
          keyboardType="number-pad"
          error={errors.days}
        />
      </Card>
      {message ? (
        <FormMessage tone={message === t.common.saved ? "ok" : "danger"}>{message}</FormMessage>
      ) : null}
      <Button label={t.common.save} onPress={() => void save()} busy={busy} />
    </Screen>
  );
}
