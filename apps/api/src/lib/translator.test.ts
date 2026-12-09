import { describe, expect, it } from "vitest";
import { batches, createTranslator, MAX_BATCH_CHARS } from "./translator";

describe("translator", () => {
  it("splits a large history into requests within the providers' limits", async () => {
    const texts = Array.from({ length: 50 }, (_, i) => `${i}`.padEnd(2000, "x"));
    const sizes: number[] = [];
    const fetchFn = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { text: string }[];
      sizes.push(body.reduce((n, b) => n + b.text.length, 0));
      return new Response(JSON.stringify(body.map((b) => ({ translations: [{ text: b.text }] }))));
    }) as typeof fetch;
    const tr = createTranslator({ AZURE_TRANSLATOR_KEY: "k" }, fetchFn);
    const res = await tr?.translate(texts, "ar", "en");
    expect(res?.texts).toEqual(texts);
    expect(sizes.length).toBeGreaterThan(1);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_BATCH_CHARS);
  });

  it("keeps order and puts an oversized text in its own batch", () => {
    const big = "y".repeat(MAX_BATCH_CHARS + 1);
    expect(batches(["a", big, "b"])).toEqual([["a"], [big], ["b"]]);
  });
});
