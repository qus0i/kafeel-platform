import { useState } from "react";
import { authClient } from "../lib/auth";
import { signUpErrorMessage } from "../lib/auth-errors";
import { locale, t } from "../lib/i18n";
import { useHoldUpdates } from "../lib/updates";
import { TermsNotice } from "./legal-links";
import { Button, Field, FormMessage } from "./ui";

/**
 * Name, email, optional username and password, then Better Auth sign-up. With `inviteCode` the
 * server makes the account a worker linked to the inviting sponsor.
 */
export function AccountForm({ inviteCode, onDone }: { inviteCode?: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  useHoldUpdates(busy || [name, email, username, password].some(Boolean));
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      // inviteCode is read by the server's sign-up hook; it is not a user field.
      const body = {
        name: name.trim(),
        email: email.trim(),
        password,
        locale,
        inviteCode,
        ...(username.trim() ? { username: username.trim() } : {}),
      };
      const res = await authClient.signUp.email(
        body as Parameters<typeof authClient.signUp.email>[0],
      );
      if (res.error) {
        setError(signUpErrorMessage(res.error));
        return;
      }
      onDone();
    } catch {
      setError(t.common.offline);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Field
        label={t.signUp.name}
        icon="user"
        value={name}
        onChangeText={setName}
        autoComplete="name"
      />
      <Field
        label={t.auth.email}
        icon="mail"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        inputMode="email"
      />
      <Field
        label={t.signUp.username}
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        placeholder={t.signUp.usernameHint}
      />
      <Field
        label={t.auth.password}
        icon="key"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        placeholder={t.signUp.passwordHint}
      />
      {error ? <FormMessage>{error}</FormMessage> : null}
      <TermsNotice />
      <Button
        label={t.signUp.create}
        onPress={() => void submit()}
        busy={busy}
        disabled={!name.trim() || !email.trim() || password.length < 8}
      />
    </>
  );
}
