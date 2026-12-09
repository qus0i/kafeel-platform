import { Hono } from "hono";

export type Bindings = {
  FILES: R2Bucket;
};

/**
 * Upload and download of private files (salary receipts) through short-lived
 * signed URLs issued by the API. The signing and the upload/download routes
 * are added with the salary module (stage 3); the bucket is never public.
 */
const app = new Hono<{ Bindings: Bindings }>();

app.get("/health", (c) => c.json({ status: "ok", service: "files-worker" }));

app.notFound((c) => c.json({ error: "not_found" }, 404));

export default app;
