import { useCallback, useEffect, useRef, useState } from "react";

type State<T> =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ok"; data: T };

/** Minimal data loader: runs `load` on mount and whenever `key` changes; `reload` re-runs it. */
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

  return { ...state, reload };
}
