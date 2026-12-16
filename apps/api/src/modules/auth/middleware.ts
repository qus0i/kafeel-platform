import type { Role } from "@kafeel/shared";
import { createMiddleware } from "hono/factory";
import type { Auth } from "./auth";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  locale: string;
};

export type AuthVariables = { user: CurrentUser; sessionId: string };

/**
 * Lets the request through only with a valid session whose user has one of
 * `roles` and is not suspended. Sets `c.var.user`.
 */
export function requireUser(auth: Auth, roles: readonly Role[]) {
  return createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    const result = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!result) return c.json({ error: "unauthorized" }, 401);

    const u = result.user;
    if (u.deletedAt) return c.json({ error: "unauthorized" }, 401);
    if (u.suspendedAt) return c.json({ error: "account_suspended" }, 403);
    if (!roles.includes(u.role as Role)) return c.json({ error: "forbidden" }, 403);
    // Admin endpoints need the authenticator-app step set up (decision 0002).
    // Turning it on takes a code from the app and signs out the other sessions,
    // and every later sign-in asks for a code.
    if (u.role === "admin" && !u.twoFactorEnabled) {
      return c.json({ error: "two_factor_required" }, 403);
    }

    c.set("user", {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role as Role,
      locale: u.locale ?? "ar",
    });
    c.set("sessionId", result.session.id);
    await next();
  });
}
