import { colors, fonts, spacing, type } from "@kafeel/ui";
import * as Notifications from "expo-notifications";
import { useUpdates } from "expo-updates";
import { type ReactNode, useEffect, useState } from "react";
import { AppState, BackHandler, Keyboard, Linking, Platform, Text, View } from "react-native";
import { format, t } from "../lib/i18n";
import { useScreenShare } from "../lib/screen-share";
import {
  checkForUpdates,
  installContent,
  useHoldUpdates,
  useRequiredBuild,
  useUpdatesHeld,
} from "../lib/updates";
import { Logo } from "./logo";
import { Button, FormMessage, Muted, Screen } from "./ui";

/**
 * Covers the whole app with "update to continue" while an update is waiting.
 * The screens stay mounted underneath, so nothing is lost before the restart,
 * and work in progress (`useHoldUpdates`) keeps the page away until it is done.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const build = useRequiredBuild();
  const held = useUpdatesHeld();
  const { isUpdateAvailable, isUpdatePending } = useUpdates();
  // She chose to go on after a failed download; the next check asks again.
  const [skipped, setSkipped] = useState(false);
  useHoldUpdates(useScreenShare().status !== "idle");

  useEffect(() => {
    const check = (options?: Parameters<typeof checkForUpdates>[0]) => {
      checkForUpdates(options)
        .then((waiting) => {
          if (waiting) setSkipped(false);
        })
        // Offline or the server is down: the app opens as usual.
        .catch(() => undefined);
    };
    check({ start: true });
    const app = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
    });
    const tapped =
      Platform.OS === "web"
        ? null
        : Notifications.addNotificationResponseReceivedListener((r) => {
            if (r.notification.request.content.data?.type === "update") check({ force: true });
          });
    return () => {
      app.remove();
      tapped?.remove();
    };
  }, []);

  const content = (isUpdateAvailable || isUpdatePending) && !skipped;
  const open = !held && (build !== null || content);

  useEffect(() => {
    if (!open) return;
    Keyboard.dismiss();
    // Back leaves the app instead of moving the screens hidden underneath.
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    return () => back.remove();
  }, [open]);

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1 }}
        importantForAccessibility={open ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={open}
      >
        {children}
      </View>
      {open ? (
        <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}>
          {build ? <BuildPage url={build.url} /> : <ContentPage onSkip={() => setSkipped(true)} />}
        </View>
      ) : null}
    </View>
  );
}

/** New screens or features: download here and restart, a few seconds. */
function ContentPage({ onSkip }: { onSkip: () => void }) {
  const { isDownloading, downloadProgress } = useUpdates();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function update() {
    setState("busy");
    try {
      await installContent();
    } catch {
      setState("failed");
    }
  }

  const percent = isDownloading ? Math.round((downloadProgress ?? 0) * 100) : null;
  return (
    <Page body={t.update.contentBody}>
      {state === "failed" ? <FormMessage>{t.update.failed}</FormMessage> : null}
      <Button label={t.update.now} busy={state === "busy"} onPress={() => void update()} />
      {state === "busy" && percent !== null ? <Muted center>{`${percent}%`}</Muted> : null}
      {/* A failing download must never lock anyone out of the app. */}
      {state === "failed" ? <Button label={t.update.skip} kind="ghost" onPress={onSkip} /> : null}
    </Page>
  );
}

/** A new native part: the APK (its download opens in the browser) or the store's page. */
function BuildPage({ url }: { url: string }) {
  const store = url.startsWith("https://apps.apple.com/")
    ? "App Store"
    : url.startsWith("https://play.google.com/")
      ? "Google Play"
      : null;
  return (
    <Page body={store ? format(t.update.storeBody, { store }) : t.update.buildBody}>
      <Button label={t.update.now} onPress={() => void Linking.openURL(url)} />
    </Page>
  );
}

function Page({ body, children }: { body: string; children: ReactNode }) {
  return (
    <Screen top>
      <View style={{ alignItems: "center", paddingTop: spacing.xl * 2, gap: spacing.md }}>
        <Logo size={72} />
        <Text
          accessibilityRole="header"
          style={{
            fontFamily: fonts.bold,
            fontSize: type.display,
            color: colors.text,
            textAlign: "center",
          }}
        >
          {t.update.title}
        </Text>
        <Muted center>{body}</Muted>
      </View>
      <View style={{ gap: spacing.md, marginTop: spacing.lg }}>{children}</View>
    </Screen>
  );
}
