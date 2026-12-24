import {
  type CreateSalaryRequest,
  parseToMinor,
  SALARY_CURRENCIES,
  salaryRecordResponseSchema,
} from "@kafeel/shared";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Image, View } from "react-native";
import { Body, Button, Card, Chip, Field, Screen, Wrap } from "../../../components/ui";
import { api } from "../../../lib/api";
import { showMessage } from "../../../lib/dialog";
import { formatMonth, t } from "../../../lib/i18n";
import { uploadReceipt } from "../../../lib/receipt-upload";
import { useHoldUpdates } from "../../../lib/updates";

function isoDay(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** This month and the two before it, newest first, as YYYY-MM. */
function recentMonths(): string[] {
  const now = new Date();
  return [0, 1, 2].map((back) => {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    return isoDay(d).slice(0, 7);
  });
}

/** Sponsor records a monthly salary payment with an optional receipt photo (annex A-3). */
export default function NewSalary() {
  const { workerId } = useLocalSearchParams<{ workerId: string }>();
  const months = recentMonths();
  const [month, setMonth] = useState(months[1] ?? months[0] ?? "");
  const [currency, setCurrency] = useState<(typeof SALARY_CURRENCIES)[number]>("JOD");
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(isoDay(new Date()));
  const [photo, setPhoto] = useState<{ uri: string; width: number; key?: string } | null>(null);
  const [error, setError] = useState<{ amount?: string; date?: string }>({});
  const [busy, setBusy] = useState(false);
  useHoldUpdates(busy || amount !== "" || photo !== null);

  async function pick(camera: boolean) {
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8 };
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return;
    }
    const result = camera
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets[0];
    if (asset) setPhoto({ uri: asset.uri, width: asset.width });
  }

  async function save() {
    const amountMinor = parseToMinor(amount, currency);
    const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(paidOn) && paidOn <= isoDay(new Date());
    setError({
      amount: amountMinor ? undefined : t.salary.invalidAmount,
      date: dateOk ? undefined : t.salary.invalidDate,
    });
    if (!amountMinor || !dateOk) return;

    setBusy(true);
    try {
      let receiptKey: string | null = null;
      if (photo) {
        try {
          // Reuse the upload when only the save failed, so a retry does not upload again.
          receiptKey = photo.key ?? (await uploadReceipt(photo.uri, photo.width));
          setPhoto({ ...photo, key: receiptKey });
        } catch {
          showMessage(t.salary.uploadFailed);
          return;
        }
      }
      const body: CreateSalaryRequest = { month, paidOn, amountMinor, currency, receiptKey };
      await api(`/v1/salary/workers/${workerId}`, salaryRecordResponseSchema, {
        method: "POST",
        body,
      });
      router.back();
    } catch {
      showMessage(t.common.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Card>
        <Body bold>{t.salary.month}</Body>
        <Wrap>
          {months.map((m) => (
            <Chip
              key={m}
              label={formatMonth(m)}
              selected={m === month}
              onPress={() => setMonth(m)}
            />
          ))}
        </Wrap>
      </Card>
      <Card>
        <Field
          label={t.salary.amount}
          icon="money"
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          placeholder="0.000"
          error={error.amount}
        />
        <Body bold>{t.salary.currency}</Body>
        <Wrap>
          {SALARY_CURRENCIES.map((c) => (
            <Chip key={c} label={c} selected={c === currency} onPress={() => setCurrency(c)} />
          ))}
        </Wrap>
        <Field
          label={t.salary.paidOn}
          value={paidOn}
          onChangeText={setPaidOn}
          placeholder={t.salary.paidOnHint}
          autoCorrect={false}
          error={error.date}
        />
      </Card>
      <Card>
        <Body bold>{t.salary.receipt}</Body>
        {photo ? (
          <View style={{ gap: 8 }}>
            <Image
              source={{ uri: photo.uri }}
              resizeMode="contain"
              style={{ width: "100%", height: 220, borderRadius: 12 }}
            />
            <Button
              icon="trash"
              label={t.salary.removePhoto}
              kind="dangerSoft"
              onPress={() => setPhoto(null)}
            />
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Button
              icon="camera"
              label={t.salary.takePhoto}
              kind="secondary"
              onPress={() => void pick(true)}
            />
            <Button
              icon="image"
              label={t.salary.pickPhoto}
              kind="secondary"
              onPress={() => void pick(false)}
            />
          </View>
        )}
      </Card>
      <Button icon="check" label={t.salary.save} onPress={() => void save()} busy={busy} />
    </Screen>
  );
}
