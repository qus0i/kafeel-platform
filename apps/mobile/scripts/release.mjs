/**
 * Sends a new version to everyone who has the apps. Full guide: docs/app-updates.md.
 *
 *   pnpm release update --channel preview --message "New salary screen"
 *       Over the air: screens, text, features. Publishes to EAS Update for both
 *       apps, then sends the "new update" notification.
 *   pnpm release build --channel preview --app worker --platform android --url https://...
 *       A new APK or store version (the native part changed). Phones ask for it
 *       from now on, so the link must already work; a store link also needs
 *       --live, once the store shows the new version to everyone.
 *   pnpm release withdraw --channel preview --app worker --platform android
 *       Takes the build of this repository's native version back.
 *
 * Options: --app sponsor|worker (update: both without it), --no-notify.
 * Needs `eas login` and RELEASE_TOKEN (the server's value for that channel).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const root = path.join(import.meta.dirname, "..");
const { nativeVersion } = JSON.parse(readFileSync(path.join(root, "native-version.json"), "utf8"));
const EAS = "eas-cli@28";
const PLATFORMS = { sponsor: ["android", "ios"], worker: ["android"] };

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

const { positionals, values: opts } = parseArgs({
  allowPositionals: true,
  options: {
    channel: { type: "string" },
    app: { type: "string" },
    platform: { type: "string" },
    message: { type: "string" },
    url: { type: "string" },
    live: { type: "boolean", default: false },
    "no-notify": { type: "boolean", default: false },
  },
});
const command = positionals[0];
if (!["update", "build", "withdraw"].includes(command)) {
  fail("usage: release.mjs update|build|withdraw ...");
}
const { channel } = opts;
if (channel !== "preview" && channel !== "production") fail("--channel preview or production");
if (opts.app && !(opts.app in PLATFORMS)) fail("--app sponsor or worker");
const token = process.env.RELEASE_TOKEN;
if (!token) fail("RELEASE_TOKEN is not set");

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

/** Arguments come from this file or were checked, so quoting for cmd.exe is enough. */
function eas(app, args, stdio = "inherit") {
  const windows = process.platform === "win32";
  return execFileSync(
    "npx",
    ["--yes", EAS, ...args].map((a) => (windows && /[^\w@./:-]/.test(a) ? `"${a}"` : a)),
    {
      cwd: root,
      encoding: "utf8",
      shell: windows,
      stdio: ["ignore", stdio, "inherit"],
      env: { ...process.env, APP_VARIANT: app, ...(stdio === "pipe" ? { FORCE_COLOR: "0" } : {}) },
    },
  );
}

/**
 * The server the apps of this channel talk to: the same EAS variable that is
 * built into them, so the update and the notification cannot go to two places.
 */
function apiUrl(app) {
  const list = eas(app, ["env:list", "--environment", channel, "--non-interactive"], "pipe");
  const url = list.match(/EXPO_PUBLIC_API_URL=(https:\/\/\S+)/)?.[1];
  // Without it the update would point every phone at localhost.
  if (!url) fail(`EXPO_PUBLIC_API_URL is not an https address in EAS "${channel}" for ${app}`);
  return url.replace(/\/$/, "");
}

async function call(base, method, pathname, body) {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) fail(`${method} ${base}${pathname}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function announce(base, to) {
  if (opts["no-notify"]) return console.log(`${to.app}: published without a notification`);
  const { devices } = await call(base, "POST", "/v1/releases/announce", to);
  console.log(`${to.app}: notification sent to ${devices} device(s)`);
}

async function update() {
  const message = opts.message ?? git("log", "-1", "--format=%s");
  if (!/^[\p{L}\p{M}\p{N} .,:;#()/_'+-]{1,120}$/u.test(message)) {
    fail("--message: up to 120 letters, numbers and simple punctuation");
  }
  if (git("status", "--porcelain")) fail("Commit or stash your changes first");
  if (channel === "production") {
    git("fetch", "origin", "main");
    if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) {
      fail("Production updates are published from the latest main only");
    }
  }

  // Check every app before publishing any.
  const apps = opts.app ? [opts.app] : Object.keys(PLATFORMS);
  const targets = [];
  for (const app of apps) {
    const base = apiUrl(app);
    for (const platform of PLATFORMS[app]) {
      const { release } = await call(
        base,
        "GET",
        `/v1/releases/latest?app=${app}&platform=${platform}`,
      );
      if (!release) {
        console.log(`${app} ${platform}: no build registered on the server yet`);
      } else if (release.nativeVersion !== nativeVersion) {
        fail(
          `${app} ${platform}: phones have native version ${release.nativeVersion}, this code needs ${nativeVersion}. ` +
            "Build and publish that version first (release build); an update would reach nobody.",
        );
      }
    }
    targets.push({ app, base });
  }

  for (const { app, base } of targets) {
    const platform = PLATFORMS[app].length > 1 ? "all" : PLATFORMS[app][0];
    // --environment takes EXPO_PUBLIC_API_URL from EAS and ignores .env.local.
    eas(app, [
      ...["update", "--channel", channel, "--environment", channel],
      ...["--platform", platform, "--message", message, "--non-interactive"],
    ]);
    await announce(base, { app });
  }
}

function target() {
  const { app, platform } = opts;
  if (!app || !PLATFORMS[app].includes(platform)) fail("--app and --platform are required");
  return { app, platform };
}

async function build() {
  const to = target();
  const { url, live } = opts;
  if (!url) fail("--url is required");
  const store = /^https:\/\/(play\.google\.com|apps\.apple\.com)\//.test(url);
  if (store && !live) {
    fail("Is the new version live for everyone in the store? Then add --live. Otherwise wait.");
  }
  if (channel === "production" && to.app === "sponsor" && !store) {
    fail("The production sponsor app is updated by its store only");
  }
  if (!store) {
    const res = await fetch(url, { method: "HEAD" });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || type.includes("text/html")) fail(`${url} is not a file (${res.status} ${type})`);
  }
  const base = apiUrl(to.app);
  await call(base, "POST", "/v1/releases", { ...to, nativeVersion, url });
  console.log(`${to.app} ${to.platform}: version ${nativeVersion} is now required`);
  await announce(base, to);
}

async function withdraw() {
  const { app, platform } = target();
  await call(apiUrl(app), "DELETE", `/v1/releases/${app}/${platform}/${nativeVersion}`);
  console.log(`${app} ${platform}: version ${nativeVersion} withdrawn`);
}

await { update, build, withdraw }[command]().catch((e) => {
  fail([e.message, e.cause?.message].filter(Boolean).join(": "));
});
