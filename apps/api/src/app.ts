import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import type { Db } from "./db/client";
import type { Env } from "./env";
import { adminRoutes } from "./modules/admin/routes";
import type { Auth } from "./modules/auth/auth";
import { consentRoutes } from "./modules/consent/routes";
import { linksRoutes } from "./modules/links/routes";
import { locationRoutes } from "./modules/location/routes";
import { healthRoutes } from "./routes/health";

export type AppServices = { db: Db; auth: Auth };

export function createApp(
  env: Pick<Env, "CORS_ORIGINS" | "APP_VERSION" | "NODE_ENV">,
  services?: AppServices,
) {
  const app = new Hono();

  if (env.NODE_ENV !== "test") app.use(logger());
  app.use(secureHeaders());
  app.use("*", cors({ origin: env.CORS_ORIGINS, credentials: true }));

  app.route("/health", healthRoutes(env.APP_VERSION));

  if (services) {
    const { db, auth } = services;
    // Better Auth: /api/auth/sign-up/email, /sign-in/email, /sign-out, /get-session, ...
    app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
    app.route("/v1/links", linksRoutes(db, auth));
    app.route("/v1/admin", adminRoutes(db, auth));
    app.route("/v1/consent", consentRoutes(db, auth));
    app.route("/v1/location", locationRoutes(db, auth));
  }

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
