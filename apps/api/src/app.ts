import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import type { Db } from "./db/client";
import type { Env } from "./env";
import type { AppleRevoker } from "./lib/apple-revoke";
import type { FilesConfig } from "./lib/files";
import type { ScreenRelay } from "./lib/livekit";
import type { PaymentGateway } from "./lib/payments";
import type { Speaker } from "./lib/speaker";
import type { StoreBilling } from "./lib/stores";
import type { Translator } from "./lib/translator";
import { accountRoutes } from "./modules/account/routes";
import { adminRoutes } from "./modules/admin/routes";
import type { Auth } from "./modules/auth/auth";
import { billingRoutes } from "./modules/billing/routes";
import { chatRoutes } from "./modules/chat/routes";
import { consentRoutes } from "./modules/consent/routes";
import { linksRoutes } from "./modules/links/routes";
import { locationRoutes } from "./modules/location/routes";
import { notifyRoutes } from "./modules/notify/routes";
import { downloadRoutes, type ReleasesConfig, releasesRoutes } from "./modules/releases/routes";
import { salaryRoutes } from "./modules/salary/routes";
import { screenRoutes } from "./modules/screen/routes";
import { healthRoutes } from "./routes/health";
import { legalRoutes } from "./routes/legal";

/** `files` is null until the files Worker is configured; receipt uploads then answer 503. */
export type AppServices = {
  db: Db;
  auth: Auth;
  files?: FilesConfig | null;
  /** Chat translation; null leaves messages untranslated. */
  translator?: Translator | null;
  /** Reading chat messages aloud; null hides the app's listen button. */
  speaker?: Speaker | null;
  /** LiveKit for screen sharing; null answers 503 to new sessions. */
  screen?: ScreenRelay | null;
  /** Subscription payments; null hides paying. `secret` signs sandbox checkout links. */
  billing?: { gateway: PaymentGateway | null; secret: string; freeAccess?: boolean };
  /** In-app subscriptions (App Store, Google Play); null turns them off. */
  stores?: StoreBilling | null;
  /** Revokes Sign in with Apple tokens on account deletion; null skips it. */
  appleRevoke?: AppleRevoker | null;
  /** Publishing app updates; null still answers what the newest build is. */
  releases?: ReleasesConfig | null;
};

export function createApp(
  env: Pick<Env, "CORS_ORIGINS" | "APP_VERSION" | "NODE_ENV"> &
    Partial<Pick<Env, "LEGAL_OPERATOR" | "SUPPORT_EMAIL">>,
  services?: AppServices,
) {
  const app = new Hono();

  if (env.NODE_ENV !== "test") app.use(logger());
  app.use(secureHeaders());
  app.use("*", cors({ origin: env.CORS_ORIGINS, credentials: true }));

  app.route("/health", healthRoutes(env.APP_VERSION));
  // Public pages the stores ask for: privacy policy, terms, account deletion.
  app.route("/legal", legalRoutes({ operator: env.LEGAL_OPERATOR, email: env.SUPPORT_EMAIL }));

  if (services) {
    const { db, auth } = services;
    // Better Auth: /api/auth/sign-up/email, /sign-in/email, /sign-out, /get-session, ...
    app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
    app.route("/v1/account", accountRoutes(db, auth, services.appleRevoke ?? null));
    app.route("/v1/links", linksRoutes(db, auth));
    app.route("/v1/admin", adminRoutes(db, auth));
    app.route("/v1/consent", consentRoutes(db, auth));
    app.route("/v1/location", locationRoutes(db, auth));
    app.route("/v1/notify", notifyRoutes(db, auth));
    app.route("/v1/releases", releasesRoutes(db, services.releases ?? null));
    app.route("/download", downloadRoutes(db));
    app.route("/v1/salary", salaryRoutes(db, auth, services.files ?? null));
    app.route(
      "/v1/chat",
      chatRoutes(db, auth, services.translator ?? null, services.speaker ?? null),
    );
    app.route("/v1/screen", screenRoutes(db, auth, services.screen ?? null));
    app.route(
      "/v1/billing",
      billingRoutes(
        db,
        auth,
        services.billing?.gateway ?? null,
        services.billing?.secret ?? "",
        services.stores ?? null,
        services.billing?.freeAccess,
      ),
    );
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
