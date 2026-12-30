import { describe, expect, it, vi } from "vitest";
import { writtenIn } from "./language";

/** A translator whose detection answers `lang`. */
const detects = (lang: string | null) => ({ detect: vi.fn(async () => lang) });

describe("writtenIn", () => {
  it("is the app language when the letters fit it, without asking Google", async () => {
    const google = detects("en");
    expect(await writtenIn("كيف حالك", "ar", google)).toBe("ar");
    expect(await writtenIn("Oli otya", "lg", google)).toBe("lg");
    expect(await writtenIn("Wo ho te sɛn", "ak", google)).toBe("ak");
    expect(await writtenIn("ከመይ ኣለኻ", "ti", google)).toBe("ti");
    expect(await writtenIn("ዛሬ አሞኛል", "am", google)).toBe("am");
    expect(google.detect).not.toHaveBeenCalled();
  });

  it("is Arabic for Arabic letters in any app, without asking Google", async () => {
    const google = detects("en");
    expect(await writtenIn("كيف حالك", "en", google)).toBe("ar");
    expect(await writtenIn("انا مريضة", "lg", google)).toBe("ar");
    expect(await writtenIn("كيف حالك", "ti", google)).toBe("ar");
    expect(google.detect).not.toHaveBeenCalled();
  });

  it("asks Google when the letters leave several of our languages open", async () => {
    expect(await writtenIn("ሎሚ ሓሚመ ኣለኹ", "ar", detects("ti"))).toBe("ti");
    expect(await writtenIn("ዛሬ አሞኛል", "en", detects("am"))).toBe("am");
    expect(await writtenIn("Ndi mulwadde leero", "en", detects("lg"))).toBe("lg");
    expect(await writtenIn("Medaase", "ar", detects("ak"))).toBe("ak");
    expect(await writtenIn("How are you", "ar", detects("en"))).toBe("en");
    expect(await writtenIn("How are you", "en", detects("en"))).toBe("en");
  });

  it("falls back to the likeliest language when Google's answer is not one of ours", async () => {
    expect(await writtenIn("inti wein", "ar", detects(null))).toBe("en");
    expect(await writtenIn("Oli otya", "en", detects(null))).toBe("en");
    expect(await writtenIn("ዛሬ አሞኛል", "ar", detects("en"))).toBe("am");
    expect(await writtenIn("How are you", "ar", null)).toBe("en");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const down = { detect: () => Promise.reject(new Error("down")) };
    expect(await writtenIn("How are you", "ar", down)).toBe("en");
    log.mockRestore();
  });

  it("leaves Arabic in Latin letters as the Arabic app's own", async () => {
    expect(await writtenIn("kifik shu 3am ta3mli", "ar", detects("ar"))).toBe("ar");
  });

  it("keeps the app language for names in another alphabet and without letters", async () => {
    const google = detects("en");
    expect(await writtenIn("راحت Fatima على Carrefour Mall اليوم", "ar", google)).toBe("ar");
    expect(await writtenIn("Please call محمد today", "en", google)).toBe("en");
    google.detect.mockClear();
    expect(await writtenIn("👍 10:30", "am", google)).toBe("am");
    expect(await writtenIn("👍 10:30", "en", google)).toBe("en");
    expect(google.detect).not.toHaveBeenCalled();
  });
});
