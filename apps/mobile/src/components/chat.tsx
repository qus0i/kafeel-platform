import {
  CHAT_MAX_LENGTH,
  type ChatMessage,
  type ChatPage,
  chatMessageResponseSchema,
  chatPageSchema,
} from "@kafeel/shared";
import { colors, fonts, spacing } from "@kafeel/ui";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError, api, apiVoid } from "../lib/api";
import { useSession } from "../lib/auth";
import { confirmDestructive, showMessage } from "../lib/dialog";
import { formatDateTime, locale, rtl, t } from "../lib/i18n";
import { listen } from "../lib/realtime";
import { useSpeech } from "../lib/speech";
import { useHoldUpdates } from "../lib/updates";
import { Icon } from "./icon";
import { AboveKeyboard, Button, ErrorView, inputStart, Loading, Muted, Screen } from "./ui";

/**
 * Sponsor-worker chat (annex A-6): text only. The reader sees a message from
 * the other side only in their own language and can listen to it; the sender
 * keeps seeing what they wrote. `path` is the messages endpoint for this
 * conversation.
 */
export function Chat({ path }: { path: string }) {
  const { data: session } = useSession();
  const me = session?.user.id;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  // "gone": the link ended, so the conversation was deleted and cannot continue.
  const [state, setState] = useState<"loading" | "error" | "ok" | "gone">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  useHoldUpdates(sending || text.trim() !== "");
  // The language the API translates to: the account's, not always this phone's.
  const [lang, setLang] = useState<string>(locale);
  // Whether there is a voice for this reader's language.
  const [canListen, setCanListen] = useState(false);
  const speech = useSpeech(path);
  const stopSpeech = speech.stop;
  const linkId = useRef<string | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  // Newest first, no duplicates (a sent message comes back over the socket too).
  const merge = useCallback((incoming: ChatMessage[]) => {
    setMessages((current) => {
      const byId = new Map(current.map((m) => [m.id, m]));
      for (const m of incoming) byId.set(m.id, m);
      return [...byId.values()].sort((a, b) =>
        a.createdAt === b.createdAt
          ? b.id.localeCompare(a.id)
          : b.createdAt.localeCompare(a.createdAt),
      );
    });
  }, []);

  const drop = useCallback((ids: ReadonlySet<string>) => {
    if (ids.size) setMessages((current) => current.filter((m) => !ids.has(m.id)));
  }, []);

  const gone = useRef(false);
  const endConversation = useCallback(() => {
    gone.current = true;
    stopSpeech();
    setMessages([]);
    setNextBefore(null);
    setState("gone");
  }, [stopSpeech]);

  const loadLatest = useCallback(async () => {
    // What the screen held when asking, to spot messages removed meanwhile.
    const asked = new Set(messagesRef.current.map((m) => m.id));
    try {
      const page = await api(path, chatPageSchema);
      // A slower request must not bring back a conversation that already ended.
      if (gone.current) return;
      if (page.messages[0]) linkId.current = page.messages[0].linkId;
      const current = messagesRef.current;
      const known = new Set(current.map((m) => m.id));
      if (!current.length) {
        setNextBefore(page.nextBefore);
      } else if (page.nextBefore && !page.messages.some((m) => known.has(m.id))) {
        // After a long outage the newest page may not reach what we hold: start
        // over from it so older pages load without a gap.
        setMessages([]);
        setNextBefore(page.nextBefore);
      } else {
        drop(removedFrom(current, asked, page));
      }
      merge(page.messages);
      setLang(page.lang ?? locale);
      setCanListen(page.listen);
      setState("ok");
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return endConversation();
      setState((s) => (s === "ok" ? s : "error"));
    }
  }, [path, merge, drop, endConversation]);

  useEffect(() => {
    void loadLatest();
    const off = listen({
      chat: (m) => {
        // Only this conversation: the first message tells us its link.
        if (linkId.current && m.linkId !== linkId.current) return;
        if (!linkId.current) {
          void loadLatest();
          return;
        }
        merge([m]);
      },
      // A moderator removed a message (App Store 1.2): gone from both sides at once.
      chatRemoved: (id) => drop(new Set([id])),
      // Messages sent while the phone was offline or in the background are not
      // replayed by the socket, so fetch the latest page again.
      connected: () => void loadLatest(),
      // Reloading answers 404 for an ended link, which closes the conversation.
      linkEnded: (id) => {
        if (!linkId.current || id === linkId.current) void loadLatest();
      },
    });
    const app = AppState.addEventListener("change", (s) => {
      if (s === "active") void loadLatest();
    });
    return () => {
      off();
      app.remove();
    };
  }, [loadLatest, merge, drop]);

  async function loadOlder() {
    if (!nextBefore || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api(`${path}?before=${encodeURIComponent(nextBefore)}`, chatPageSchema);
      merge(page.messages);
      setNextBefore(page.nextBefore);
    } catch {
      // Scrolling up again retries.
    } finally {
      setLoadingMore(false);
    }
  }

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    // Clear now so anything typed while sending is kept; put the text back on failure.
    setText("");
    try {
      const { message } = await api(path, chatMessageResponseSchema, {
        method: "POST",
        body: { body },
      });
      linkId.current = message.linkId;
      merge([message]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return endConversation();
      setText((current) => (current ? current : body));
      showMessage(t.common.error);
    } finally {
      setSending(false);
    }
  }

  if (state === "loading") return <Loading />;
  if (state === "error") return <ErrorView onRetry={() => void loadLatest()} />;
  if (state === "gone") {
    return (
      <Screen>
        <Muted>{t.notify.linkEndedTitle}</Muted>
        <Button label={t.common.back} kind="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <SafeAreaView
      style={[styles.screen, { direction: rtl ? "rtl" : "ltr" }]}
      edges={["bottom", "left", "right"]}
    >
      <AboveKeyboard>
        <FlatList
          inverted
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => (
            <Bubble
              message={item}
              mine={item.senderId === me}
              lang={lang}
              reportPath={`${path}/${item.id}/report`}
              onListen={canListen ? () => void speech.toggle(item.id) : undefined}
              speaking={speech.current?.id === item.id ? speech.current : null}
            />
          )}
          contentContainerStyle={styles.list}
          // One tap on "listen" is enough while the keyboard is open.
          keyboardShouldPersistTaps="handled"
          onEndReached={() => void loadOlder()}
          onEndReachedThreshold={0.3}
          // Inverted list: the footer is the top.
          ListFooterComponent={loadingMore ? <ActivityIndicator /> : undefined}
        />
        <View style={styles.composer}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t.chat.placeholder}
            placeholderTextColor={colors.textMuted}
            maxLength={CHAT_MAX_LENGTH}
            multiline
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.chat.send}
            onPress={() => void send()}
            disabled={!text.trim() || sending}
            style={[styles.send, { opacity: !text.trim() || sending ? 0.5 : 1 }]}
          >
            {sending ? (
              <ActivityIndicator color={colors.primaryText} />
            ) : (
              <Icon name="send" color={colors.primaryText} size={20} />
            )}
          </Pressable>
        </View>
      </AboveKeyboard>
    </SafeAreaView>
  );
}

/**
 * Messages a moderator removed while the screen was open, for a screen that
 * missed the realtime event: held before the reload and missing from the
 * newest page, within the stretch it covers. With no older page that is the
 * whole conversation, otherwise only what is newer than its oldest message.
 * Messages that arrived during the reload were not held, so they are kept.
 */
function removedFrom(held: ChatMessage[], asked: ReadonlySet<string>, page: ChatPage) {
  const returned = new Set(page.messages.map((m) => m.id));
  const oldest = page.messages.at(-1)?.createdAt;
  const covered = (m: ChatMessage) =>
    !page.nextBefore || (oldest !== undefined && m.createdAt > oldest);
  return new Set(
    held.filter((m) => asked.has(m.id) && !returned.has(m.id) && covered(m)).map((m) => m.id),
  );
}

function Bubble({
  message,
  mine,
  lang,
  reportPath,
  onListen,
  speaking,
}: {
  message: ChatMessage;
  mine: boolean;
  /** The reader's language. */
  lang: string;
  reportPath: string;
  /** Plays or stops this message; missing when the reader's language has no voice. */
  onListen?: () => void;
  speaking: { loading: boolean } | null;
}) {
  const [reported, setReported] = useState(false);

  // Store rules (App Store 1.2, Google Play UGC): a message from the other side
  // can be reported; the platform admin reviews it.
  function report() {
    confirmDestructive(t.chat.reportConfirm, () => {
      apiVoid(reportPath, { method: "POST", body: {} })
        .then(() => {
          setReported(true);
          showMessage(t.chat.reported);
        })
        .catch(() => showMessage(t.common.error));
    });
  }
  // My own messages are shown as I wrote them, the other side's only in my
  // language. If the translation failed, the original with a note is better than
  // hiding the message; the next reload tries again.
  const foreign = !mine && message.sourceLang !== lang;
  const missing = foreign && message.translated === null;
  const shown = foreign && message.translated !== null ? message.translated : message.body;
  // Google's terms ask for its name next to its translations.
  const note = missing
    ? t.chat.notTranslated
    : !foreign
      ? null
      : message.translatedBy === "google"
        ? "Google Translate"
        : t.chat.translated;
  return (
    <Pressable
      onLongPress={mine || reported ? undefined : report}
      style={[styles.bubble, mine ? styles.mine : styles.theirs]}
    >
      <Text style={[styles.text, mine && { color: colors.primaryText }]}>{shown}</Text>
      <View style={styles.footer}>
        <View style={styles.footerText}>
          <Text style={[styles.meta, mine && { color: colors.primaryText }]}>
            {formatDateTime(message.createdAt)}
            {note ? ` · ${note}` : ""}
          </Text>
          {mine || reported ? null : (
            <Text style={styles.report} onPress={report} accessibilityRole="button">
              {t.chat.report}
            </Text>
          )}
        </View>
        {onListen && !mine && !missing ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.chat.listen}
            accessibilityState={{ selected: speaking !== null, busy: speaking?.loading ?? false }}
            onPress={onListen}
            hitSlop={8}
            style={styles.listen}
          >
            {speaking?.loading ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Icon name={speaking ? "stop" : "speaker"} color={colors.primary} size={22} />
            )}
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.md, gap: spacing.sm, flexGrow: 1 },
  bubble: {
    maxWidth: "80%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    gap: 2,
  },
  mine: { alignSelf: "flex-end", backgroundColor: colors.primary, borderBottomEndRadius: 6 },
  theirs: {
    alignSelf: "flex-start",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomStartRadius: 6,
  },
  // Android cuts what hangs below the line height: at 24 the dots of a final "ي" were cut off.
  text: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 26, color: colors.text },
  meta: { fontFamily: fonts.regular, fontSize: 11, color: colors.textMuted, opacity: 0.85 },
  footer: { flexDirection: "row", alignItems: "flex-end", gap: spacing.md },
  footerText: { flexShrink: 1, flexGrow: 1, gap: 2 },
  listen: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  report: { fontFamily: fonts.regular, fontSize: 11, color: colors.textMuted },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    padding: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 46,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: 23,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
    textAlign: inputStart,
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
});
