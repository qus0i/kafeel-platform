import type { ar } from "./locales/ar";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

/** Arabic is the source of truth: every other language must have the same keys. */
export type Messages = Widen<typeof ar>;
