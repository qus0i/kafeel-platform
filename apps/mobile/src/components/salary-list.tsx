import { formatMinor, type SalaryRecord } from "@kafeel/shared";
import { colors, fonts, radius } from "@kafeel/ui";
import { Image, Linking, Pressable, Text, View } from "react-native";
import { formatDate, formatMonth, t } from "../lib/i18n";
import { Badge, Card, EmptyState, IconTile, Muted, start } from "./ui";

/** Salary history, shown the same way to the sponsor and the worker (acceptance test 5). */
export function SalaryList({ records }: { records: SalaryRecord[] }) {
  if (records.length === 0) return <EmptyState icon="money" title={t.salary.none} />;
  return (
    <>
      {records.map((r) => (
        <Card key={r.id}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <IconTile icon="money" size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  fontFamily: fonts.semibold,
                  fontSize: 16,
                  color: colors.text,
                  textAlign: start,
                }}
              >
                {formatMonth(r.month)}
              </Text>
              <Muted>{formatDate(r.paidOn)}</Muted>
            </View>
            <Text
              style={{
                fontFamily: fonts.bold,
                fontSize: 17,
                color: colors.primary,
                writingDirection: "ltr",
              }}
            >
              {`${formatMinor(r.amountMinor, r.currency)} ${r.currency}`}
            </Text>
          </View>
          {r.receiptUrl ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t.salary.viewReceipt}
              onPress={() => r.receiptUrl && void Linking.openURL(r.receiptUrl)}
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Image
                source={{ uri: r.receiptUrl }}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: radius.sm,
                  backgroundColor: colors.surfaceMuted,
                }}
                resizeMode="cover"
              />
              <Text style={{ fontFamily: fonts.medium, color: colors.primary }}>
                {t.salary.viewReceipt}
              </Text>
            </Pressable>
          ) : (
            <Badge tone="muted" label={t.salary.noReceipt} />
          )}
        </Card>
      ))}
    </>
  );
}
