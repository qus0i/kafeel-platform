import { describe, expect, it } from "vitest";
import { getMessages, isRtl, messages } from "./index";

function keysOf(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("i18n", () => {
  it("every locale has exactly the Arabic keys", () => {
    const reference = keysOf(messages.ar).sort();
    for (const [locale, m] of Object.entries(messages)) {
      expect(keysOf(m).sort(), locale).toEqual(reference);
    }
  });

  it("falls back to Arabic for unknown locales", () => {
    expect(getMessages("xx-YY")).toBe(messages.ar);
    expect(getMessages("en-US")).toBe(messages.en);
  });

  it("knows Arabic is right-to-left", () => {
    expect(isRtl("ar-JO")).toBe(true);
    expect(isRtl("en")).toBe(false);
  });
});
