import { Redirect } from "expo-router";
import { Loading } from "../components/ui";
import { useSession } from "../lib/auth";
import { variant } from "../lib/variant";

/** Entry: signed out → sign-in; signed in → this app's home. */
export default function Home() {
  const { data: session, isPending } = useSession();

  if (isPending) return <Loading />;
  if (!session) return <Redirect href="/sign-in" />;
  return <Redirect href={`/${variant}`} />;
}
