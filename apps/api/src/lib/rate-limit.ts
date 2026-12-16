import type { Context } from "hono";
import { createMiddleware } from "hono/factory";

/**
 * The caller's IP as Caddy reports it. Caddy (kafeel-infra) overwrites
 * X-Forwarded-For with the client address it trusts (behind Cloudflare, the
 * CF-Connecting-IP of a request that really came from Cloudflare), so the first
 * entry is the client. Other headers, such as CF-Connecting-IP itself, reach
 * the API unchanged from whoever sent the request and must not be trusted.
 */
export function clientIp(c: Context): string | undefined {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
}

/**
 * Small fixed-window, in-memory rate limit for public endpoints outside Better
 * Auth (which has its own). One API process per environment, so memory is enough.
 */
export function rateLimit({
  windowMs,
  max,
  keyOf,
}: {
  windowMs: number;
  max: number;
  /** Defaults to the client IP; e.g. the signed-in user's id for per-user limits. */
  keyOf?: (c: Context) => string | undefined;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return createMiddleware(async (c, next) => {
    const key = keyOf?.(c) ?? clientIp(c) ?? "local";
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { count: 1, resetAt: now + windowMs });
    } else if (++entry.count > max) {
      c.header("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return c.json({ error: "too_many_requests" }, 429);
    }
    await next();
  });
}
