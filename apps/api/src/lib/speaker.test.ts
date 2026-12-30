import { describe, expect, it } from "vitest";
import { createSpeaker } from "./speaker";

const answer = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("speaker", () => {
  it("is off without a key", () => {
    expect(createSpeaker({})).toBeNull();
    expect(createSpeaker({ GEMINI_API_KEY: "" })).toBeNull();
  });

  it("has no voice for Oromo and Kirundi", () => {
    const speaker = createSpeaker({ GEMINI_API_KEY: "k" });
    const spoken = ["ar", "en", "am", "om", "ti", "lg", "rn", "ak"].filter((l) =>
      speaker?.speaks(l),
    );
    expect(spoken).toEqual(["ar", "en", "am", "ti", "lg", "ak"]);
  });

  it("sends the text as it is, the key in a header, and returns the recording", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const fetchFn = (async (u: unknown, i?: RequestInit) => {
      url = String(u);
      init = i;
      return Response.json({
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "UklGRg==" } }] } },
        ],
      });
    }) as typeof fetch;
    const speaker = createSpeaker({ GEMINI_API_KEY: "secret" }, fetchFn);
    expect(await speaker?.speak("ሰላም")).toEqual({ audio: "UklGRg==", mime: "audio/wav" });
    expect(url).not.toContain("secret");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("secret");
    expect(JSON.parse(String(init?.body)).contents[0].parts).toEqual([{ text: "ሰላም" }]);
  });

  it("fails on an error or an answer without audio", async () => {
    const down = createSpeaker({ GEMINI_API_KEY: "k" }, answer({}, 429));
    await expect(down?.speak("hi")).rejects.toThrow("429");
    const empty = createSpeaker({ GEMINI_API_KEY: "k" }, answer({ candidates: [{}] }));
    await expect(empty?.speak("hi")).rejects.toThrow("no audio");
  });
});
