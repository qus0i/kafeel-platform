import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

type State<T> =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ok"; data: T };

/**
 * Minimal data loader: runs `load` on mount and whenever `key` changes; `reload` re-runs it.
 * It also refreshes quietly when the screen regains focus or the app comes back to the
 * foreground, so data changed elsewhere (a link ended by the other side) does not go stale.
 */
export function useQuery<T>(load: () => Promise<T>, key = "") {
  const [state, setState] = useState<State<T>>({ status: "loading" });
  const loadRef = useRef(load);
  loadRef.current = load;
  const run = useRef(0);

  const reload = useCallback(async () => {
    const id = ++run.current;
    setState((s) => (s.status === "ok" ? s : { status: "loading" }));
    try {
      const data = await loadRef.current();
      if (id === run.current) setState({ status: "ok", data });
    } catch (error) {
      if (id === run.current) setState({ status: "error", error });
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the trigger, not read inside
  useEffect(() => {
    void reload();
  }, [key, reload]);

  // Skip the first focus: the effect above already loads on mount.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) void reload();
      focused.current = true;
    }, [reload]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void reload();
    });
    return () => sub.remove();
  }, [reload]);

  return { ...state, reload };
}
