import { signFileUrl } from "@kafeel/shared/file-signing";
import { describe, expect, it } from "vitest";
import app, { type Bindings } from "./index";

const secret = "k".repeat(32);
const key =
  "receipts/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg";

/** In-memory stand-in for the R2 binding, enough for these routes. */
function fakeBucket() {
  const store = new Map<string, { body: ArrayBuffer; type?: string }>();
  return {
    store,
    async get(k: string) {
      const o = store.get(k);
      return o ? { body: o.body, httpMetadata: { contentType: o.type } } : null;
    },
    async put(k: string, body: ArrayBuffer, opts: { httpMetadata?: { contentType?: string } }) {
      if (store.has(k)) return null;
      store.set(k, { body, type: opts.httpMetadata?.contentType });
      return {};
    },
    async delete(k: string) {
      store.delete(k);
    },
  };
}

async function url(method: "GET" | "PUT" | "DELETE", contentType?: string) {
  const { url } = await signFileUrl({
    baseUrl: "http://files.test",
    secret,
    method,
    key,
    ttlSeconds: 60,
    contentType,
  });
  return url;
}

describe("files-worker", () => {
  const bucket = fakeBucket();
  const env = { FILES: bucket, FILES_SIGNING_KEY: secret } as unknown as Bindings;
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  it("GET /health is ok", async () => {
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(200);
  });

  it("uploads, reads and deletes with signed URLs only", async () => {
    const unsigned = await app.request(`/files/${key}`, { method: "PUT", body: jpeg }, env);
    expect(unsigned.status).toBe(403);

    const put = await app.request(
      await url("PUT", "image/jpeg"),
      {
        method: "PUT",
        body: jpeg,
        headers: { "content-type": "image/jpeg", "content-length": String(jpeg.byteLength) },
      },
      env,
    );
    expect(put.status).toBe(201);

    // The same key cannot be overwritten.
    const again = await app.request(
      await url("PUT", "image/jpeg"),
      {
        method: "PUT",
        body: jpeg,
        headers: { "content-type": "image/jpeg", "content-length": String(jpeg.byteLength) },
      },
      env,
    );
    expect(again.status).toBe(409);

    // A GET URL cannot be used to delete.
    const getUrl = await url("GET");
    const wrong = await app.request(getUrl, { method: "DELETE" }, env);
    expect(wrong.status).toBe(403);

    const get = await app.request(getUrl, {}, env);
    expect(get.status).toBe(200);
    expect(get.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(jpeg);

    const del = await app.request(await url("DELETE"), { method: "DELETE" }, env);
    expect(del.status).toBe(204);
    expect(bucket.store.size).toBe(0);
  });

  it("refuses other content types and oversized files", async () => {
    const html = await app.request(
      await url("PUT", "text/html"),
      {
        method: "PUT",
        body: "<p>",
        headers: { "content-type": "text/html", "content-length": "3" },
      },
      env,
    );
    expect(html.status).toBe(415);
    const big = await app.request(
      await url("PUT", "image/png"),
      {
        method: "PUT",
        body: "x",
        headers: { "content-type": "image/png", "content-length": String(6 * 1024 * 1024) },
      },
      env,
    );
    expect(big.status).toBe(413);
  });

  it("serves APKs to anyone, whole or in ranges, and never anything else", async () => {
    const size = 1000;
    const apks = {
      async get(k: string, opts: { range?: Headers }) {
        if (k !== "apk/worker/2.apk") return null;
        const r = opts.range?.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
        const range = !r
          ? undefined
          : r[1]
            ? { offset: Number(r[1]), length: r[2] ? Number(r[2]) - Number(r[1]) + 1 : undefined }
            : { suffix: Number(r[2]) };
        return { body: "apk", size, httpEtag: '"e"', range };
      },
    };
    const get = (path: string, range?: string) =>
      app.request(path, { headers: range ? { range } : {} }, {
        ...env,
        FILES: apks,
      } as unknown as Bindings);

    const whole = await get("/apk/worker/2.apk");
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(whole.headers.get("content-length")).toBe("1000");
    for (const [asked, sent] of [
      ["bytes=0-99", "bytes 0-99/1000"],
      ["bytes=400-", "bytes 400-999/1000"],
      ["bytes=-10", "bytes 990-999/1000"],
      ["bytes=990-2000", "bytes 990-999/1000"],
    ]) {
      const part = await get("/apk/worker/2.apk", asked);
      expect(part.status, asked).toBe(206);
      expect(part.headers.get("content-range")).toBe(sent);
    }
    expect((await get("/apk/worker/2.apk", "bytes=1000-")).status).toBe(416);
    expect((await get("/apk/worker/3.apk")).status).toBe(404);
    expect((await get("/apk/receipts/1.apk")).status).toBe(404);
    // Receipts stay behind signed URLs.
    expect((await get(`/apk/../files/${key}`)).status).toBe(403);
  });

  it("everything else is 404", async () => {
    const res = await app.request("/files/../../etc/passwd", {}, env);
    expect(res.status).toBe(404);
  });
});
