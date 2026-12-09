import { formatMinor, type SalaryRecord } from "@kafeel/shared";
import { Image, Linking, Pressable } from "react-native";
import { format, formatDate, formatMonth, t } from "../lib/i18n";
import { Body, Card, Muted } from "./ui";

/** Salary history, shown the same way to the sponsor and the worker (acceptance test 5). */
export function SalaryList({ records }: { records: SalaryRecord[] }) {
  if (records.length === 0) return <Muted>{t.salary.none}</Muted>;
  return (
    <>
      {records.map((r) => (
        <Card key={r.id}>
          <Body bold>{formatMonth(r.month)}</Body>
          <Muted>
            {format(t.salary.paidLine, {
              amount: formatMinor(r.amountMinor, r.currency),
              currency: r.currency,
              date: formatDate(r.paidOn),
            })}
          </Muted>
          {r.receiptUrl ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t.salary.viewReceipt}
              onPress={() => r.receiptUrl && void Linking.openURL(r.receiptUrl)}
            >
              <Image
                source={{ uri: r.receiptUrl }}
                style={{ width: 96, height: 96, borderRadius: 8, marginTop: 8 }}
                resizeMode="cover"
              />
            </Pressable>
          ) : (
            <Muted>{t.salary.noReceipt}</Muted>
          )}
        </Card>
      ))}
    </>
  );
}
