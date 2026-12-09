import { createMiddleware } from "hono/factory";
import type { Db } from "../../db/client";
import type { AuthVariables } from "../auth/middleware";
import { hasActiveSubscription } from "./service";

/**
 * Runs after `requireUser`. A sponsor without paid time left gets
 * 402 `subscription_required`; other roles pass. Decided 2026-12-09: without a
 * subscription a sponsor can only pay (and see or end their links).
 */
export function requireSubscription(db: Db) {
  return createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    const u = c.var.user;
    if (u.role === "sponsor" && !(await hasActiveSubscription(db, u.id))) {
      return c.json({ error: "subscription_required" }, 402);
    }
    await next();
  });
}
