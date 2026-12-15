import { Redirect, router } from "expo-router";
import { AccountForm } from "../components/account-form";
import { SocialButtons } from "../components/social-buttons";
import { AuthScreen, Button } from "../components/ui";
import { t } from "../lib/i18n";
import { variant } from "../lib/variant";

/** Sponsor sign-up. Workers join with a code (join.tsx); admins are created on the server. */
export default function SignUp() {
  if (variant !== "sponsor") return <Redirect href="/sign-in" />;
  return (
    <AuthScreen
      title={t.signUp.title}
      subtitle={t.signUp.subtitle}
      footer={
        <>
          <SocialButtons signUp />
          <Button
            label={t.signUp.haveAccount}
            kind="ghost"
            onPress={() => router.replace("/sign-in")}
          />
        </>
      }
    >
      <AccountForm onDone={() => router.replace("/")} />
    </AuthScreen>
  );
}
