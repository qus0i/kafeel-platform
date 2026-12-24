import { describe, expect, it } from "vitest";
import { getMessages, isRtl, messages, resolveLocale } from "./index";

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

  it("translations keep every {placeholder} of the English text", () => {
    const strings = (obj: object, prefix = ""): [string, string][] =>
      Object.entries(obj).flatMap(([k, v]) =>
        typeof v === "object" && v !== null
          ? strings(v, `${prefix}${k}.`)
          : [[`${prefix}${k}`, String(v)] as [string, string]],
      );
    const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    const english = Object.fromEntries(strings(messages.en));
    for (const [locale, m] of Object.entries(messages)) {
      for (const [key, text] of strings(m)) {
        expect(holes(text), `${locale} ${key}`).toEqual(holes(english[key] ?? ""));
      }
    }
  });

  it("tells the worker the way to stop location sharing by its button's name", () => {
    for (const [locale, m] of Object.entries(messages)) {
      for (const text of [m.location.consentBody, m.location.notificationBody]) {
        expect(text, locale).toContain(`«${m.links.unlink}»`);
      }
    }
  });

  it("falls back to Arabic for unknown locales", () => {
    expect(getMessages("xx-YY")).toBe(messages.ar);
    expect(getMessages("en-US")).toBe(messages.en);
  });

  it("resolves unsupported locales to Arabic, so the fallback stays right-to-left", () => {
    expect(resolveLocale("fr-FR")).toBe("ar");
    expect(isRtl(resolveLocale("fr-FR"))).toBe(true);
    expect(resolveLocale("en-GB")).toBe("en");
  });

  it("knows Arabic is right-to-left", () => {
    expect(isRtl("ar-JO")).toBe(true);
    expect(isRtl("en")).toBe(false);
  });
});

describe("locale names", () => {
  it("every locale has a display name", async () => {
    const { LOCALES, LOCALE_NAMES } = await import("./index");
    for (const l of LOCALES) expect(LOCALE_NAMES[l], l).toBeTruthy();
  });
});

describe("format", () => {
  it("fills placeholders and leaves unknown ones", async () => {
    const { format } = await import("./index");
    expect(format("Workers: {count} {x}", { count: 3 })).toBe("Workers: 3 {x}");
  });
});
