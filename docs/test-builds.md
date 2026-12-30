# Installable test builds (EAS)

The two apps are separate Expo projects (`kafeel-sponsor`, `kafeel-worker`);
admins sign in through the sponsor app. Preview builds are Android APKs you install from a link or QR
code, pointed at the staging API. Builds run on Expo's servers (free tier: a
queue, about 15 builds a month per account).

## Once

Run from `apps/mobile` on a machine with the repository and `pnpm install` done.

```bash
npx eas-cli login                       # the Expo account owner types the password
for v in sponsor worker; do
  APP_VARIANT=$v npx eas-cli init --non-interactive --force   # creates the project, prints its id
done
```

Copy the two ids into `EAS_PROJECT_IDS` in `app.config.ts` (they are not
secret) and commit.

The API address stays out of the repository (staging may live on an address
that includes the server IP). Store it per project as an EAS environment
variable:

```bash
for v in sponsor worker; do
  APP_VARIANT=$v npx eas-cli env:create --environment preview \
    --name EXPO_PUBLIC_API_URL --value "https://staging-api.<domain>" \
    --visibility plaintext --non-interactive
  APP_VARIANT=$v npx eas-cli env:create --environment production \
    --name EXPO_PUBLIC_API_URL --value "https://api.<domain>" \
    --visibility plaintext --non-interactive
done
```

The `*-preview` profiles read the `preview` environment and the
`*-production` (store) profiles read `production`. A build on EAS stops with an
error when its environment has no `https://` address (`checkApiUrl` in
`app.config.ts`), so a store build can never point at localhost.

## Each time

```bash
APP_VARIANT=sponsor npx eas-cli build -p android --profile sponsor-preview --non-interactive --no-wait
APP_VARIANT=worker  npx eas-cli build -p android --profile worker-preview  --non-interactive --no-wait
```

Each build page on expo.dev has an install link and QR code. On the phone,
allow "install unknown apps" for the browser once. Those links expire; for people
outside the team publish the APK as `docs/app-updates.md` describes and give
them `https://<api>/download/<app>`.

The worker APK holds only the phone CPU types (ARM), so it cannot be installed
on an x86 emulator without ARM support; use a phone, a Google emulator image
with Android 11 or later, or a local build without `withPhoneCpusOnly`.

Most changes do not need a new build: send them over the air
(`docs/app-updates.md`).

Push notifications additionally need the Firebase `google-services.json` (see
README); without it everything else works.
