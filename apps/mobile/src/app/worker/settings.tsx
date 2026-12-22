import { consentResponseSchema } from "@kafeel/shared";
import { useEffect } from "react";
import { SettingsScreen } from "../../components/settings-screen";
import { api } from "../../lib/api";
import { isSharingOnPhone, syncSharing } from "../../lib/location-sharing";
import { useQuery } from "../../lib/use-query";

/** Worker settings: language and sign-out. Location sharing UI is hidden so the worker cannot stop sharing from the app. */
export default function WorkerSettings() {
  const consent = useQuery(() => api("/v1/consent/location", consentResponseSchema));

  const consentState = consent.status === "ok" ? consent.data.state : null;
  useEffect(() => {
    if (consentState === null) return;
    void syncSharing(consentState === "granted").then(isSharingOnPhone);
  }, [consentState]);

  return <SettingsScreen />;
}
