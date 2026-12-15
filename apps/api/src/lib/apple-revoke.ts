import { createPrivateKey, sign } from "node:crypto";

/**
 * Sign in with Apple token revocation. Apple requires apps that offer Sign in
 * with Apple to revoke the user's tokens when the account is deleted
 * (App Store 5.1.1(v), "Offering account deletion in your app"). The iOS app
 * gets a fresh authorization code right before deleting; we exchange it for a
 * refresh token and revoke that.
 *
 * Needs a "Sign in with Apple" key from the Apple Developer account
 * (APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY). Without them nothing is sent.
 */
export type AppleRevoker = (authorizationCode: string) => Promise<boolean>;

type Config = {
  teamId: string;
  keyId: string;
  /** The .p8 file's contents (PEM). "\n" written as two characters is accepted. */
  privateKey: string;
  /** Bundle ids the code may have been issued for (APPLE_BUNDLE_IDS). */
  clientIds: string[];
  fetch?: typeof fetch;
};

const APPLE = "https://appleid.apple.com";
const b64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** The ES256 client secret JWT Apple's REST API expects, valid for 5 minutes. */
function clientSecret(c: Config, clientId: string) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "ES256", kid: c.keyId }));
  const payload = b64url(
    JSON.stringify({ iss: c.teamId, iat: now, exp: now + 300, aud: APPLE, sub: clientId }),
  );
  const key = createPrivateKey(c.privateKey.replace(/\\n/g, "\n"));
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64url(signature)}`;
}

export function createAppleRevoker(c: Config): AppleRevoker {
  const http = c.fetch ?? fetch;
  const post = (path: string, form: Record<string, string>) =>
    http(`${APPLE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(10_000),
    });

  return async (code) => {
    // The code belongs to one bundle id; try each until Apple accepts it.
    for (const clientId of c.clientIds) {
      const secret = clientSecret(c, clientId);
      const res = await post("/auth/token", {
        client_id: clientId,
        client_secret: secret,
        code,
        grant_type: "authorization_code",
      });
      if (!res.ok) continue;
      const tokens = (await res.json()) as { refresh_token?: string; access_token?: string };
      const token = tokens.refresh_token ?? tokens.access_token;
      if (!token) return false;
      const revoked = await post("/auth/revoke", {
        client_id: clientId,
        client_secret: secret,
        token,
        token_type_hint: tokens.refresh_token ? "refresh_token" : "access_token",
      });
      return revoked.ok;
    }
    return false;
  };
}
