import { latestLocationSchema } from "@kafeel/shared";
import { Linking, Platform } from "react-native";
import { api } from "../lib/api";
import { format, formatDateTime, t } from "../lib/i18n";
import { useQuery } from "../lib/use-query";
import { LocationMap } from "./location-map";
import { Body, Button, Card, Muted, Title } from "./ui";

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

  return (
    <Card>
      <Title>{t.location.title}</Title>
      {consent === "none" ? <Muted>{t.location.consentNone}</Muted> : null}
      {consent === "withdrawn" ? <Muted>{t.location.consentWithdrawn}</Muted> : null}
      {consent === "granted" && !location ? <Muted>{t.location.noneYet}</Muted> : null}
      {location ? (
        <>
          <LocationMap latitude={location.latitude} longitude={location.longitude} />
          <Body>
            {format(t.location.lastUpdate, { date: formatDateTime(location.recordedAt) })}
          </Body>
          <Button
            label={t.location.openMap}
            kind="secondary"
            onPress={() => void Linking.openURL(mapUrl(location.latitude, location.longitude))}
          />
        </>
      ) : null}
    </Card>
  );
}
