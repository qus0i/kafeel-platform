import type { Server as HttpServer } from "node:http";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { loadEnv } from "./env";
import { startJobs } from "./jobs/boss";
import { createAppleStore } from "./lib/apple-iap";
import { createAppleRevoker } from "./lib/apple-revoke";
import { filesConfig } from "./lib/files";
import { createGooglePlay } from "./lib/google-play";
import { createScreenRelay } from "./lib/livekit";
import { createMailer } from "./lib/mailer";
import { sandboxGateway } from "./lib/payments";
import { createSpeaker } from "./lib/speaker";
import { createTranslator } from "./lib/translator";
import { createAuth } from "./modules/auth/auth";
import { startNotifications } from "./modules/notify/service";
import { watchLinkEnds } from "./modules/screen/service";
import { attachRealtime } from "./realtime/socket";

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
const auth = createAuth(db, env, createMailer(env));
const files = filesConfig(env);
const translator = createTranslator(env);
const speaker = createSpeaker(env);
const screen = createScreenRelay(env);
const billingSecret = `${env.BETTER_AUTH_SECRET}:billing-sandbox`;
const billing = {
  gateway:
    env.BILLING_GATEWAY === "sandbox" ? sandboxGateway(env.BETTER_AUTH_URL, billingSecret) : null,
  secret: billingSecret,
  freeAccess: env.BILLING_GATEWAY === "free",
};
const appleRevoke =
  env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY
    ? createAppleRevoker({
        teamId: env.APPLE_TEAM_ID,
        keyId: env.APPLE_KEY_ID,
        privateKey: env.APPLE_PRIVATE_KEY,
        clientIds: env.APPLE_BUNDLE_IDS,
      })
    : null;
const stores = {
  productId: env.STORE_PRODUCT_ID,
  apple: env.APPLE_APP_ID
    ? createAppleStore({ bundleId: env.APPLE_IAP_BUNDLE_ID, appAppleId: env.APPLE_APP_ID })
    : null,
  google:
    env.GOOGLE_PLAY_SERVICE_ACCOUNT && env.GOOGLE_PLAY_RTDN_TOKEN
      ? createGooglePlay({
          packageName: env.GOOGLE_PLAY_PACKAGE,
          serviceAccount: JSON.parse(env.GOOGLE_PLAY_SERVICE_ACCOUNT),
          notificationToken: env.GOOGLE_PLAY_RTDN_TOKEN,
        })
      : null,
};
const push = { accessToken: env.EXPO_ACCESS_TOKEN };
const app = createApp(env, {
  db,
  auth,
  files,
  translator,
  speaker,
  screen,
  billing,
  appleRevoke,
  stores,
  releases: env.RELEASE_TOKEN ? { token: env.RELEASE_TOKEN, push } : null,
});
watchLinkEnds(screen);
if (env.NODE_ENV !== "test") startNotifications(db, push);

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`[api] listening on :${info.port} (${env.NODE_ENV})`);
});

const io = attachRealtime(server as HttpServer, env.CORS_ORIGINS, auth, db);
const boss = await startJobs(env.DATABASE_URL, db, files, screen);

async function shutdown(signal: string) {
  console.log(`[api] ${signal} received, shutting down`);
  io.close();
  await boss.stop({ graceful: true });
  await pool.end();
  server.close(() => process.exit(0));
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
