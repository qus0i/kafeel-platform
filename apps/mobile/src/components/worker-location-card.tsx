import { latestLocationSchema } from "@kafeel/shared";
import { spacing } from "@kafeel/ui";
import { Linking, Platform, View } from "react-native";
import { api } from "../lib/api";
import { format, formatDateTime, t } from "../lib/i18n";
import { useQuery } from "../lib/use-query";
import { LocationMap } from "./location-map";
import { Button, Card, ListItem } from "./ui";

function mapUrl(lat: number, lng: number) {
  if (Platform.OS === "ios") return `https://maps.apple.com/?ll=${lat},${lng}&q=${lat},${lng}`;
  if (Platform.OS === "android") return `geo:${lat},${lng}?q=${lat},${lng}`;
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
}

/** Sponsor's view of a linked worker's last location, only while she consents (annex A). */
export function WorkerLocationCard({ workerId }: { workerId: string }) {
  const latest = useQuery(
    () => api(`/v1/location/workers/${workerId}/latest`, latestLocationSchema),
    workerId,
  );
  if (latest.status !== "ok") return null;
  const { consent, location } = latest.data;

  const status =
    consent === "none"
      ? t.location.consentNone
      : consent === "withdrawn"
        ? t.location.consentWithdrawn
        : location
          ? format(t.location.lastUpdate, { date: formatDateTime(location.recordedAt) })
          : t.location.noneYet;
  return (
    <Card>
      <View style={{ marginHorizontal: -spacing.md, marginTop: -spacing.sm }}>
        <ListItem
          icon="pin"
          tone={consent === "granted" ? "brand" : "muted"}
          title={t.location.title}
          subtitle={status}
        />
      </View>
      {location ? (
        <>
          <LocationMap latitude={location.latitude} longitude={location.longitude} />
          <Button
            icon="map"
            label={t.location.openMap}
            kind="secondary"
            onPress={() => void Linking.openURL(mapUrl(location.latitude, location.longitude))}
          />
        </>
      ) : null}
    </Card>
  );
}
