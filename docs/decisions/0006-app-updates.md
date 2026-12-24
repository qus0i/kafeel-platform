# 0006: Updating the installed apps

Date: 2026-12-24. Sources read that day: Expo (EAS Update, pricing, billing
FAQ), Google Play Device and Network Abuse policy, Apple App Review Guidelines
2.5.2 and Developer Program License 3.3.1(B), Android developer verification.

## Decision (Qusai, 2026-12-24)

Everyone who has an app gets every update without uninstalling: a notification
says there is one, and the app cannot be used until it is installed. This holds
for the sponsor app (Android and iPhone) and the worker app (APK).

Two kinds of update, because a phone can only replace part of an app by itself:

| Kind        | When                                                             | How it reaches the phone                                                                                  |
| ----------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Content** | Screens, text, features, fixes: anything in TypeScript or images | EAS Update (`expo-updates`): downloaded inside the app, which restarts into it. A few seconds.            |
| **Build**   | The native part changed: a new native module, permission or icon | Worker app: the new APK, from `GET /download/worker`. Sponsor app: the store. Installed over the old one. |

`nativeVersion` in `apps/mobile/native-version.json` tells them apart. It is the
Expo runtime version, so EAS never sends content to a build that cannot run it.
`pnpm test` compares a fingerprint of the native part with the saved one and
fails when it changed without the number going up.

## Mandatory, with four exceptions

`UpdateGate` covers the whole app with "update to continue". It stays away when:

1. The phone is offline or the server is down. A failed check opens the app.
2. Something would be lost: unsent text, a half-filled salary, a payment, a live
   screen (`useHoldUpdates`). The page appears when that is finished.
3. A store version is not live for everyone yet. The build is registered by
   hand after the store shows it (`release build --live`).
4. The content download failed. "Continue without updating" appears, and the
   next check asks again. A build has no such button: a bad one is withdrawn on
   the server instead, and phones stop asking for it.

## Store rules

- Both stores allow new JavaScript in an installed app, as long as it does not
  change what the app is for or bypass review. Changes to payment and
  permissions therefore go through a store build.
- The sponsor app from a store never links to an APK. The API answer is checked
  in the app (`isStoreUrl`), not only in the release command.
- `storeBuild` also reads the EAS channel of the installed build. The config
  that travels with an update has no `storeBuild`, so without this an update
  would have shown the web payment button in store builds.

## What was not used

- **Our own update server.** Same protocol, but code signing, storage and
  rollbacks would be ours to run. The free EAS plan covers 1,000 updating users
  a month; the app only depends on the URL in `app.config.ts`, so it can move.
- **CodePush.** Retired by Microsoft in 2025.
- **Google Play In-App Updates.** Only works for apps installed from Play, so
  not for the worker app, and it is one more native module.
- **Installing the APK from inside the app.** Needs `REQUEST_INSTALL_PACKAGES`,
  which Play Protect treats as suspicious in a monitoring app and Play forbids
  for this purpose. The browser downloads it instead.
- **Silent updates.** Expo's default (applied at the second start) leaves people
  on old versions for days; the decision is that everyone is on the latest.
- **Fingerprint as runtime version.** It differs between Windows, Linux and EAS
  builders, and updates would silently reach nobody. A plain number, guarded by
  the fingerprint in CI, fails loudly instead.
- **EAS links for the APK.** They expire. The file is in our R2 bucket.

## Limits to know

- Phones with an app from before this change need one last manual install.
- Android developer verification reaches all countries from January 2027: an APK
  whose package is not registered to a verified developer needs a 24-hour
  "advanced" install. `com.kafeel.worker` has to be registered in the Play
  Console account before then, with an APK signed by the EAS key.
