import { type Invitation, invitationResponseSchema } from "@kafeel/shared";
import { colors, fonts, radius, spacing } from "@kafeel/ui";
import { useEffect, useState } from "react";
import { Share, Text, View } from "react-native";
import { Button, ErrorView, IconTile, Loading, Muted, Notice, Screen } from "../../components/ui";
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
        <Notice tone="warn">{state.message}</Notice>
      </Screen>
    ) : (
      <ErrorView onRetry={() => void create()} />
    );
  }

  const { code, expiresAt } = state.invitation;
  return (
    <Screen>
      <View
        style={{
          alignItems: "center",
          gap: spacing.md,
          paddingVertical: spacing.xl,
          borderRadius: radius.lg,
          borderWidth: 1.5,
          borderStyle: "dashed",
          borderColor: colors.primary,
          backgroundColor: colors.primarySoft,
        }}
      >
        <IconTile icon="ticket" size={56} />
        <Text
          selectable
          style={{
            fontSize: 38,
            fontFamily: fonts.bold,
            letterSpacing: 6,
            textAlign: "center",
            color: colors.primary,
            writingDirection: "ltr",
          }}
        >
          {code}
        </Text>
      </View>
      <Muted center>{format(t.links.inviteHelp, { date: formatDate(expiresAt) })}</Muted>
      <Button
        icon="share"
        label={t.links.share}
        onPress={() => void Share.share({ message: format(t.links.shareMessage, { code }) })}
      />
    </Screen>
  );
}
