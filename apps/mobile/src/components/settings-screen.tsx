import { LOCALE_NAMES, LOCALES } from "@kafeel/i18n";
import { colors } from "@kafeel/ui";
import { Text } from "react-native";
import { authClient } from "../lib/auth";
import { showMessage } from "../lib/dialog";
import { locale, setLocale, t } from "../lib/i18n";
import { Body, Button, Card, Row, Screen, Title } from "./ui";

/** Language and sign-out, shared by all three apps. The language is also saved on the account for chat translation. */
export function SettingsScreen() {
  async function choose(next: (typeof LOCALES)[number]) {
    // Save on the account first: chat translation reads it there. If that fails
    // (offline, expired session) keep the current language and say so.
    const result = await authClient.updateUser({ locale: next }).catch(() => null);
    if (!result || result.error) return showMessage(t.common.error);
    await setLocale(next);
  }

  return (
    <Screen>
      <Title>{t.settings.language}</Title>
      {LOCALES.map((l) => (
        <Card key={l} onPress={() => void choose(l)}>
          <Row>
            <Body bold={l === locale}>{LOCALE_NAMES[l]}</Body>
            {l === locale ? <Text style={{ color: colors.primary, fontSize: 18 }}>✓</Text> : null}
          </Row>
        </Card>
      ))}
      <Button label={t.auth.signOut} kind="secondary" onPress={() => void authClient.signOut()} />
    </Screen>
  );
}
