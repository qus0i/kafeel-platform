import { generateKeyPairSync, verify } from "node:crypto";
import { expect, it } from "vitest";
import { createAppleRevoker } from "./apple-revoke";

it("exchanges the code and revokes the refresh token with a valid ES256 client secret", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const calls: { url: string; form: URLSearchParams }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    const form = new URLSearchParams(String(init.body));
    calls.push({ url, form });
    if (url.endsWith("/auth/token")) {
      // The first bundle id is not the one the code was issued for.
      if (form.get("client_id") !== "com.kafeel.sponsor")
        return new Response("{}", { status: 400 });
      return Response.json({ refresh_token: "r1", access_token: "a1" });
    }
    return new Response(null, { status: 200 });
  }) as unknown as typeof fetch;

  const revoke = createAppleRevoker({
    teamId: "TEAM",
    keyId: "KEY",
    privateKey: privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString()
      .replace(/\n/g, "\\n"),
    clientIds: ["com.other.app", "com.kafeel.sponsor"],
    fetch: fake,
  });
  expect(await revoke("code-1")).toBe(true);

  const last = calls.at(-1);
  expect(last?.url).toBe("https://appleid.apple.com/auth/revoke");
  expect(last?.form.get("token")).toBe("r1");
  expect(last?.form.get("token_type_hint")).toBe("refresh_token");

  const [h, p, s] = String(last?.form.get("client_secret")).split(".");
  expect(JSON.parse(Buffer.from(String(h), "base64url").toString())).toEqual({
    alg: "ES256",
    kid: "KEY",
  });
  expect(JSON.parse(Buffer.from(String(p), "base64url").toString())).toMatchObject({
    iss: "TEAM",
    sub: "com.kafeel.sponsor",
    aud: "https://appleid.apple.com",
  });
  const ok = verify(
    "sha256",
    Buffer.from(`${h}.${p}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(String(s), "base64url"),
  );
  expect(ok).toBe(true);
});

it("returns false when Apple refuses the code", async () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const revoke = createAppleRevoker({
    teamId: "T",
    keyId: "K",
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    clientIds: ["com.kafeel.sponsor"],
    fetch: (async () => new Response("{}", { status: 400 })) as unknown as typeof fetch,
  });
  expect(await revoke("bad")).toBe(false);
});
