import { describe, expect, it } from "vitest";
import { normalizeLocale } from "./locales";

describe("normalizeLocale", () => {
  it("keeps supported languages and strips regions", () => {
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("am")).toBe("am");
  });

  it("falls back to Arabic", () => {
    expect(normalizeLocale("fr")).toBe("ar");
    expect(normalizeLocale(undefined)).toBe("ar");
    expect(normalizeLocale(42)).toBe("ar");
  });
});
