import { spacing } from "@kafeel/ui";
import { Redirect, router } from "expo-router";
import { View } from "react-native";
import { AccountForm } from "../components/account-form";
import { SocialButtons } from "../components/social-buttons";
import { Button, Screen, Title } from "../components/ui";
import { t } from "../lib/i18n";
import { variant } from "../lib/variant";

/** Sponsor sign-up. Workers join with a code (join.tsx); admins are created on the server. */
export default function SignUp() {
  if (variant !== "sponsor") return <Redirect href="/sign-in" />;
  return (
    <Screen>
      <View style={{ gap: spacing.lg, paddingTop: spacing.xl * 2 }}>
        <Title>{t.signUp.title}</Title>
        <AccountForm onDone={() => router.replace("/")} />
        <SocialButtons signUp />
        <Button
          label={t.signUp.haveAccount}
          kind="secondary"
          onPress={() => router.replace("/sign-in")}
        />
      </View>
    </Screen>
  );
}
