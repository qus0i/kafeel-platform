import { Redirect } from "expo-router";
import { Loading } from "../components/ui";
import { useSession } from "../lib/auth";
import { roleFitsApp } from "../lib/variant";

/** Entry: signed out → sign-in; signed in → the home of the account's role. */
export default function Home() {
  const { data: session, isPending } = useSession();

  if (isPending) return <Loading />;
  if (!session) return <Redirect href="/sign-in" />;
  const role = session.user.role;
  if (!roleFitsApp(role)) return <Redirect href="/sign-in" />;
  return <Redirect href={`/${role}`} />;
}
