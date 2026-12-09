import { colors } from "@kafeel/ui";
import { Camera, Map as MapView, Marker } from "@maplibre/maplibre-react-native";
import { View } from "react-native";

/** OpenFreeMap: free vector tiles, no key, no per-request cost. */
const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** The worker's last location on a small map (annex A-3). Native only; see location-map.web.tsx. */
export function LocationMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  return (
    <View style={{ height: 220, borderRadius: 12, overflow: "hidden" }}>
      <MapView mapStyle={MAP_STYLE} touchRotate={false} touchPitch={false} logo={false}>
        <Camera center={[longitude, latitude]} zoom={15} />
        <Marker lngLat={[longitude, latitude]} anchor="bottom">
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              backgroundColor: colors.primary,
              borderWidth: 3,
              borderColor: colors.background,
            }}
          />
        </Marker>
      </MapView>
    </View>
  );
}
