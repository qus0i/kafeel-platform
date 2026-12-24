import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
  useFonts,
} from "@expo-google-fonts/ibm-plex-sans-arabic";
import { colors } from "@kafeel/ui";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { UpdateGate } from "../components/update-gate";
import { registerLocationTask } from "../lib/location-sharing";

// Worker app on Android only; a no-op elsewhere. Must run before any screen.
registerLocationTask();

export default function RootLayout() {
  // The app font (IBM Plex Sans Arabic, see `fonts` in @kafeel/ui). If loading
  // fails the system font is used rather than blocking the app.
  const [loaded, error] = useFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });
  if (!loaded && !error) return null;

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <UpdateGate>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        />
      </UpdateGate>
    </SafeAreaProvider>
  );
}
