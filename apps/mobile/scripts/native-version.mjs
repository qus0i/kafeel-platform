/**
 * Guards over-the-air updates (docs/app-updates.md). An update may only reach
 * phones whose installed app has the same native part, and `nativeVersion` in
 * native-version.json is what tells them apart. This compares a fingerprint of
 * the native part (Expo config, native modules, icons) with the saved one:
 *
 *   node scripts/native-version.mjs           fail if the native part changed (pnpm test)
 *   node scripts/native-version.mjs --bump    new native part: next version, users need a new build
 *   node scripts/native-version.mjs --accept  same version: only if no build with it is out yet
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const file = path.join(root, "native-version.json");
// Comes with expo; resolved from there because it is not our own dependency.
const require = createRequire(createRequire(import.meta.url).resolve("expo/package.json"));
const { createFingerprintAsync, SourceSkips } = require("@expo/fingerprint");

/** The worker app is Android only. */
const TARGETS = [
  ["sponsor", "android"],
  ["sponsor", "ios"],
  ["worker", "android"],
];
/** Parts of the config that do not change what an update can run on. */
const sourceSkips =
  SourceSkips.ExpoConfigVersions |
  SourceSkips.ExpoConfigRuntimeVersionIfString |
  SourceSkips.ExpoConfigExtraSection |
  SourceSkips.PackageJsonScriptsAll |
  SourceSkips.AutolinkingConfigPaths |
  SourceSkips.EasJson |
  SourceSkips.Easignore |
  SourceSkips.GitIgnore;

async function fingerprints() {
  const found = {};
  for (const [variant, platform] of TARGETS) {
    process.env.APP_VARIANT = variant;
    const { hash } = await createFingerprintAsync(root, {
      platforms: [platform],
      sourceSkips,
      silent: true,
    });
    found[`${variant}-${platform}`] = hash;
  }
  return found;
}

const mode = process.argv[2] ?? "--check";
if (!["--check", "--bump", "--accept"].includes(mode)) {
  console.error("usage: native-version.mjs [--bump | --accept]");
  process.exit(2);
}
if (mode === "--check" && process.platform === "win32") {
  console.log("native-version: checked in CI (Linux), skipped on Windows");
  process.exit(0);
}
// Set on EAS or by hand; they would change the fingerprint from one machine to the next.
delete process.env.GOOGLE_SERVICES_JSON;
delete process.env.EAS_PROJECT_ID;

const saved = JSON.parse(readFileSync(file, "utf8"));
const now = await fingerprints();
const changed = Object.keys(now).filter((k) => now[k] !== saved.fingerprints[k]);

if (mode === "--check") {
  if (changed.length === 0) {
    console.log(`native-version: ${saved.nativeVersion}, native part unchanged`);
  } else {
    console.error(
      `The native part changed (${changed.join(", ")}), so version ${saved.nativeVersion} on phones cannot run this code.
If a build with version ${saved.nativeVersion} is out: node scripts/native-version.mjs --bump (users will need a new APK / store version).
If not yet: node scripts/native-version.mjs --accept`,
    );
    process.exit(1);
  }
} else {
  const nativeVersion = saved.nativeVersion + (mode === "--bump" ? 1 : 0);
  writeFileSync(file, `${JSON.stringify({ nativeVersion, fingerprints: now }, null, 2)}\n`);
  console.log(`native-version: ${nativeVersion}`);
}
