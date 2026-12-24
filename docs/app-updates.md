# Sending an update to everyone

Why it works this way: `docs/decisions/0006-app-updates.md`. Commands run in
`apps/mobile`, on a machine where `npx eas-cli whoami` shows the Expo account,
with the server's `RELEASE_TOKEN` in the environment:

```bash
export RELEASE_TOKEN=...            # PowerShell: $env:RELEASE_TOKEN = "..."
```

`--channel preview` is the test apps (staging API), `--channel production` the
real ones. Try every update on `preview` first.

## Which kind is it?

Run `pnpm --filter @kafeel/mobile test` (CI does the same).

- **It passes:** the native part is unchanged. Send it over the air.
- **It fails:** a native module, permission, icon or app setting changed. Run
  `node scripts/native-version.mjs --bump`, commit, and make a new build.
  (`--accept` keeps the number: only when no phone has a build with it yet.)

The check cannot see code inside the plugin functions of `app.config.ts`
(`withAndroidManifest` and similar). Bump by hand after changing those.

## Over the air (screens, text, features)

```bash
pnpm release update --channel preview --message "New salary screen"
```

This publishes to both apps, then sends "there is a new update". Without
`--app` both apps are updated; `--no-notify` leaves the notification out (the
app still asks at the next start).

If the update needs a new API route, deploy the API **first**: phones that open
the app get the update right away.

The address of the API is part of the content too. When it moves (a new
domain), change `EXPO_PUBLIC_API_URL` in EAS and send an update: phones follow
without a new build.

**Undo:** find the last good update and publish it again, for each app:

```bash
APP_VARIANT=worker npx eas-cli update:list --branch preview
APP_VARIANT=worker npx eas-cli update:republish --group <id of the good one>
```

Phones go back to it the next time the app is opened.

## New worker build (APK)

1. Build: `APP_VARIANT=worker npx eas-cli build -p android --profile worker-preview`.
   The EAS signing key must stay the same, or phones refuse to install over the
   old app.
2. Download the APK from the build page, install it over the old app on a real
   phone and open it.
3. Put it in R2, named after the native version:

   ```bash
   cd ../files-worker
   npx wrangler r2 object put kafeel-files-staging/apk/worker/2.apk \
     --file ~/Downloads/worker.apk --remote
   ```

   Published files are cached for a day and never change. For another APK with
   the same content, bump the version.
4. Require it:

   ```bash
   cd ../mobile
   pnpm release build --channel preview --app worker --platform android \
     --url https://<files worker>/apk/worker/2.apk
   ```

People who do not have the app yet use `https://<api>/download/worker`, which
always leads to the newest APK. Print that one in guides and QR codes.

The test build of the sponsor app works the same way with `--app sponsor`.

## New sponsor build (stores)

1. Build with `sponsor-production`, submit, wait for approval.
2. Release to **100%** of users and wait until the store shows the new version.
   Phones that are asked for a version the store does not offer yet are stuck.
3. `pnpm release build --channel production --app sponsor --platform ios --url https://apps.apple.com/app/id<id> --live`
   (Android: `https://play.google.com/store/apps/details?id=com.kafeel.sponsor`).

## If people cannot install a build

Withdraw it at once. Phones stop asking for it the next time they check:

```bash
pnpm release withdraw --channel preview --app worker --platform android
```

## Keep safe

- Whoever controls the Expo account can send code to every phone. Two-factor
  authentication stays on, and robot tokens are not shared.
- `RELEASE_TOKEN` can require any link and notify everyone. One per server.
- The free Expo plan covers 1,000 users who download an update per month, both
  apps together, and 15 Android and 15 iOS builds. Beyond that updates stop
  until the next month or a paid plan.
