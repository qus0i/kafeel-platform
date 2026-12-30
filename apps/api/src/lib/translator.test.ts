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

  it("detects a language in the app's own codes, and only with a Google key", async () => {
    const sent: string[] = [];
    let answer = "rw";
    const fetchFn = (async (_url: unknown, init?: RequestInit) => {
      sent.push(...(JSON.parse(String(init?.body)) as { q: string[] }).q);
      return new Response(JSON.stringify({ data: { detections: [[{ language: answer }]] } }));
    }) as typeof fetch;
    const tr = createTranslator({ GOOGLE_TRANSLATE_API_KEY: "k" }, fetchFn);
    // Kinyarwanda stands for Kirundi, its near twin.
    expect(await tr?.detect("Ndarwaye uyu musi")).toBe("rn");
    answer = "ar-Latn";
    expect(await tr?.detect("kifik shu 3am ta3mli")).toBe("ar");
    answer = "de";
    expect(await tr?.detect("inti wein")).toBeNull();
    // Only the start is sent, never half an emoji.
    await tr?.detect("👍".repeat(300));
    expect(sent.at(-1)).toBe("👍".repeat(200));

    const azureOnly = createTranslator({ AZURE_TRANSLATOR_KEY: "k" }, fetchFn);
    expect(await azureOnly?.detect("How are you")).toBeNull();
    expect(sent).toHaveLength(4);
  });

  it("keeps order and puts an oversized text in its own batch", () => {
    const big = "y".repeat(MAX_BATCH_CHARS + 1);
    expect(batches(["a", big, "b"])).toEqual([["a"], [big], ["b"]]);
  });
});
