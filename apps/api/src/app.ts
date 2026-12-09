import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import type { Env } from "./env";
import { healthRoutes } from "./routes/health";

export function createApp(env: Pick<Env, "CORS_ORIGINS" | "APP_VERSION" | "NODE_ENV">) {
  const app = new Hono();

  if (env.NODE_ENV !== "test") app.use(logger());
  app.use(secureHeaders());
  app.use("*", cors({ origin: env.CORS_ORIGINS, credentials: true }));

  app.route("/health", healthRoutes(env.APP_VERSION));

  // Feature modules mount here, e.g. app.route("/v1/links", linksRoutes(deps)).

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
