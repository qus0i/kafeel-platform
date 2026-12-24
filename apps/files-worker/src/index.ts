import {
  APK_PATH_PATTERN,
  type FileMethod,
  RECEIPT_CONTENT_TYPES,
  RECEIPT_KEY_PATTERN,
  RECEIPT_MAX_BYTES,
  verifyFileSignature,
} from "@kafeel/shared/file-signing";
import { Hono } from "hono";
import { cors } from "hono/cors";

export type Bindings = {
  FILES: R2Bucket;
  /** Same value as the API's FILES_SIGNING_KEY. Set with `wrangler secret put`. */
  FILES_SIGNING_KEY: string;
};

/**
 * Private files (salary receipts) in R2, reachable only through short-lived
 * URLs signed by the API. The bucket itself is never public. The Worker knows
 * nothing about users: the API decides who may read or write which key.
 */
const app = new Hono<{ Bindings: Bindings }>();

app.get("/health", (c) => c.json({ status: "ok", service: "files-worker" }));

// Signed URLs are the credential, so any origin may use them (the apps on web during development).
app.use("/files/*", cors({ origin: "*", allowMethods: ["GET", "PUT", "DELETE"] }));

app.on(["GET", "PUT", "DELETE"], "/files/*", async (c) => {
  const key = c.req.path.slice("/files/".length);
  if (!RECEIPT_KEY_PATTERN.test(key)) return c.json({ error: "not_found" }, 404);

  const method = c.req.method as FileMethod;
  const contentType = method === "PUT" ? (c.req.header("content-type") ?? "") : undefined;
  const ok = await verifyFileSignature({
    secret: c.env.FILES_SIGNING_KEY,
    method,
    key,
    expires: Number(c.req.query("exp")),
    sig: c.req.query("sig") ?? "",
    contentType,
  });
  if (!ok) return c.json({ error: "forbidden" }, 403);

  if (method === "GET") {
    const obj = await c.env.FILES.get(key);
    if (!obj) return c.json({ error: "not_found" }, 404);
    return new Response(obj.body, {
      headers: {
        "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
        "cache-control": "private, max-age=300",
        "access-control-allow-origin": "*",
      },
    });
  }

  if (method === "DELETE") {
    await c.env.FILES.delete(key);
    return c.body(null, 204);
  }

  // PUT: one upload per key, an image, at most RECEIPT_MAX_BYTES.
  if (!(RECEIPT_CONTENT_TYPES as readonly string[]).includes(contentType ?? "")) {
    return c.json({ error: "unsupported_type" }, 415);
  }
  const length = Number(c.req.header("content-length"));
  if (!Number.isFinite(length) || length <= 0) return c.json({ error: "length_required" }, 411);
  if (length > RECEIPT_MAX_BYTES) return c.json({ error: "too_large" }, 413);
  const body = await c.req.arrayBuffer();
  if (body.byteLength > RECEIPT_MAX_BYTES) return c.json({ error: "too_large" }, 413);

  const stored = await c.env.FILES.put(key, body, {
    httpMetadata: { contentType },
    onlyIf: { etagDoesNotMatch: "*" },
  });
  if (!stored) return c.json({ error: "exists" }, 409);
  return c.body(null, 201);
});

/**
 * App builds (APK), public because anyone may install the app. Uploaded with
 * wrangler (docs/app-updates.md), never through this Worker. Ranges let a phone
 * on a weak connection resume the download instead of starting over.
 */
app.get("/apk/*", async (c) => {
  const key = c.req.path.slice(1);
  if (!APK_PATH_PATTERN.test(key)) return c.json({ error: "not_found" }, 404);
  const range = c.req.header("range");
  const obj = await c.env.FILES.get(key, range ? { range: c.req.raw.headers } : {});
  if (!obj) return c.json({ error: "not_found" }, 404);
  // R2 answers a range that starts after the end with the whole file.
  if (Number(range?.match(/^bytes=(\d+)-/)?.[1] ?? 0) >= obj.size) {
    return c.body(null, 416, { "content-range": `bytes */${obj.size}` });
  }

  const [, name, file] = key.split("/");
  const headers = new Headers({
    "content-type": "application/vnd.android.package-archive",
    "content-disposition": `attachment; filename="kafeel-${name}-${file}"`,
    "accept-ranges": "bytes",
    // One version, one file: a published APK never changes.
    "cache-control": "public, max-age=86400, immutable",
    etag: obj.httpEtag,
  });
  if (!range || !obj.range) {
    headers.set("content-length", String(obj.size));
    return new Response(obj.body, { headers });
  }
  const { start, length } = span(obj.range, obj.size);
  headers.set("content-length", String(length));
  headers.set("content-range", `bytes ${start}-${start + length - 1}/${obj.size}`);
  return new Response(obj.body, { status: 206, headers });
});

/** What part of the file R2 returned (it leaves the fields it did not use undefined). */
function span(range: { offset?: number; length?: number; suffix?: number }, size: number) {
  const start = range.suffix === undefined ? (range.offset ?? 0) : Math.max(size - range.suffix, 0);
  return { start, length: Math.min(range.length ?? size, size - start) };
}

app.notFound((c) => c.json({ error: "not_found" }, 404));

export default app;
