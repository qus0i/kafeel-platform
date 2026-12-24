import { consentResponseSchema } from "@kafeel/shared";
import { router } from "expo-router";
import { useEffect } from "react";
import { FirstLinkConsentScreen } from "../../components/location-consent";
import { Loading } from "../../components/ui";
import { api } from "../../lib/api";
import { useQuery } from "../../lib/use-query";

/** The consent screen again, for a worker who said "not now" or stopped sharing earlier. */
export default function WorkerLocation() {
  const consent = useQuery(() => api("/v1/consent/location", consentResponseSchema));
  const c = consent.status === "ok" ? consent.data : null;
  // Already sharing, the link has ended, or the server cannot be reached: nothing to agree to.
  const done = consent.status === "error" || (c !== null && (c.state === "granted" || !c.linkId));
  useEffect(() => {
    if (done) router.back();
  }, [done]);

  if (!c || done) return <Loading />;
  return (
    <FirstLinkConsentScreen consent={c} onAgreed={consent.reload} onDismiss={() => router.back()} />
  );
}
