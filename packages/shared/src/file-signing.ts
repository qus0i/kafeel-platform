/**
 * Short-lived signed URLs for private files (salary receipts). The API signs,
 * the files Worker verifies; both hold the same FILES_SIGNING_KEY. Uses Web
 * Crypto only, so it runs in Node and in Cloudflare Workers alike.
 *
 * The signature covers the method, the object key, the expiry and (for uploads)
 * the content type, so a URL for one action cannot be reused for another.
 */
export type FileMethod = "GET" | "PUT" | "DELETE";

export {
  RECEIPT_CONTENT_TYPES,
  RECEIPT_KEY_PATTERN,
  RECEIPT_MAX_BYTES,
  type ReceiptContentType,
} from "./receipts";

export { APK_PATH_PATTERN } from "./releases";

const encoder = new TextEncoder();

function payload(method: FileMethod, key: string, expires: number, contentType = "") {
  return `${method}\n${key}\n${expires}\n${contentType}`;
}

function toBase64Url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signFileUrl(opts: {
  baseUrl: string;
  secret: string;
  method: FileMethod;
  key: string;
  ttlSeconds: number;
  contentType?: string;
  now?: number;
}): Promise<{ url: string; expires: number }> {
  const expires = Math.floor((opts.now ?? Date.now()) / 1000) + opts.ttlSeconds;
  const sig = await hmac(opts.secret, payload(opts.method, opts.key, expires, opts.contentType));
  const url = new URL(`/files/${opts.key}`, opts.baseUrl);
  url.searchParams.set("exp", String(expires));
  url.searchParams.set("sig", sig);
  return { url: url.toString(), expires };
}

/** True when `sig` is valid for this request and has not expired. */
export async function verifyFileSignature(opts: {
  secret: string;
  method: FileMethod;
  key: string;
  expires: number;
  sig: string;
  contentType?: string;
  now?: number;
}): Promise<boolean> {
  if (!Number.isInteger(opts.expires)) return false;
  if (opts.expires < Math.floor((opts.now ?? Date.now()) / 1000)) return false;
  const expected = await hmac(
    opts.secret,
    payload(opts.method, opts.key, opts.expires, opts.contentType),
  );
  return timingSafeEqual(expected, opts.sig);
}
