import { describe, expect, it } from "vitest";
import { RECEIPT_KEY_PATTERN, signFileUrl, verifyFileSignature } from "./file-signing";

const secret = "s".repeat(32);
const key =
  "receipts/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg";

async function signed(method: "GET" | "PUT", contentType?: string) {
  const { url } = await signFileUrl({
    baseUrl: "https://files.example.test",
    secret,
    method,
    key,
    ttlSeconds: 60,
    contentType,
  });
  const u = new URL(url);
  return { u, expires: Number(u.searchParams.get("exp")), sig: u.searchParams.get("sig") ?? "" };
}

describe("file signing", () => {
  it("accepts its own signature and rejects changes", async () => {
    const { u, expires, sig } = await signed("PUT", "image/jpeg");
    expect(u.pathname).toBe(`/files/${key}`);
    const ok = { secret, method: "PUT" as const, key, expires, sig, contentType: "image/jpeg" };
    expect(await verifyFileSignature(ok)).toBe(true);
    expect(await verifyFileSignature({ ...ok, method: "DELETE" })).toBe(false);
    expect(await verifyFileSignature({ ...ok, contentType: "image/png" })).toBe(false);
    expect(await verifyFileSignature({ ...ok, key: key.replace("jpg", "png") })).toBe(false);
    expect(await verifyFileSignature({ ...ok, secret: "x".repeat(32) })).toBe(false);
    expect(await verifyFileSignature({ ...ok, expires: expires + 1 })).toBe(false);
  });

  it("rejects an expired URL", async () => {
    const { expires, sig } = await signed("GET");
    const later = (expires + 1) * 1000;
    expect(
      await verifyFileSignature({ secret, method: "GET", key, expires, sig, now: later }),
    ).toBe(false);
  });

  it("receipt keys are strict", () => {
    expect(RECEIPT_KEY_PATTERN.test(key)).toBe(true);
    expect(RECEIPT_KEY_PATTERN.test("receipts/../x.jpg")).toBe(false);
    expect(RECEIPT_KEY_PATTERN.test(key.replace(".jpg", ".exe"))).toBe(false);
  });
});
