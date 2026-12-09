import { type Invitation, invitationResponseSchema } from "@kafeel/shared";
import { colors, fonts, spacing } from "@kafeel/ui";
import { useEffect, useState } from "react";
import { Share, Text } from "react-native";
import { Button, Card, ErrorView, Loading, Muted, Screen } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { format, formatDate, t } from "../../lib/i18n";

/** Creates one invitation code and shows it big, with a share button. */
export default function Invite() {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "ok"; invitation: Invitation }
    | { kind: "error"; message: string | null }
  >({ kind: "loading" });

  async function create() {
    setState({ kind: "loading" });
    try {
      const res = await api("/v1/links/invitations", invitationResponseSchema, { method: "POST" });
      setState({ kind: "ok", invitation: res.invitation });
    } catch (err) {
      const tooMany = err instanceof ApiError && err.code === "too_many_pending_invitations";
      setState({ kind: "error", message: tooMany ? t.links.tooManyInvites : null });
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: create once when the screen opens
  useEffect(() => {
    void create();
  }, []);

  if (state.kind === "loading") return <Loading />;
  if (state.kind === "error") {
    return state.message ? (
      <Screen>
        <Muted>{state.message}</Muted>
      </Screen>
    ) : (
      <ErrorView onRetry={() => void create()} />
    );
  }

  const { code, expiresAt } = state.invitation;
  return (
    <Screen>
      <Card>
        <Text
          selectable
          style={{
            fontSize: 40,
            fontFamily: fonts.bold,
            letterSpacing: 6,
            textAlign: "center",
            color: colors.primary,
            paddingVertical: spacing.lg,
            writingDirection: "ltr",
          }}
        >
          {code}
        </Text>
      </Card>
      <Muted>{format(t.links.inviteHelp, { date: formatDate(expiresAt) })}</Muted>
      <Button
        label={t.links.share}
        onPress={() => void Share.share({ message: format(t.links.shareMessage, { code }) })}
      />
    </Screen>
  );
}
