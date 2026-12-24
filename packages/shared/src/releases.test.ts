import { describe, expect, it } from "vitest";
import { APK_PATH_PATTERN, appReleaseSchema, isStoreUrl } from "./releases";

describe("releases", () => {
  it("only https links are accepted for a build", () => {
    const release = { app: "worker", platform: "android", nativeVersion: 2 };
    const ok = (url: string) => appReleaseSchema.safeParse({ ...release, url }).success;
    expect(ok("https://files.example.com/apk/worker/2.apk")).toBe(true);
    expect(ok("http://files.example.com/apk/worker/2.apk")).toBe(false);
    expect(ok("intent://example")).toBe(false);
  });

  it("tells a store page from an APK link", () => {
    expect(isStoreUrl("https://play.google.com/store/apps/details?id=com.kafeel.sponsor")).toBe(
      true,
    );
    expect(isStoreUrl("https://apps.apple.com/jo/app/id123")).toBe(true);
    expect(isStoreUrl("https://play.google.com.evil.example/x")).toBe(false);
    expect(isStoreUrl("https://files.example.com/apk/sponsor/2.apk")).toBe(false);
    expect(isStoreUrl("not a url")).toBe(false);
  });

  it("APK paths are one app and one version, nothing else", () => {
    expect(APK_PATH_PATTERN.test("apk/worker/12.apk")).toBe(true);
    for (const bad of ["apk/admin/1.apk", "apk/worker/0.apk", "apk/worker/../1.apk", "receipts/1"])
      expect(APK_PATH_PATTERN.test(bad), bad).toBe(false);
  });
});
