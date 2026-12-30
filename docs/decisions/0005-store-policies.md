# 0005: Apple App Store and Google Play policies

Date: 2026-12-15. Sources read that day: Apple App Review Guidelines (last
updated 2026-10-16), Google Play Developer Program Policies (background
location, foreground services, account deletion, payments, malware /
stalkerware, target API level).

## What the code does for each rule

| Rule                                                                                                                            | Where                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple 1.2 / Play UGC: report objectionable content, block abusive users, act within 24 h, published contact                     | "Report" under every message from the other side (`POST …/messages/:id/report`), admin "Reported messages" screen with remove message + suspend + mark handled, deleting the account ends all contact (a block is still open, see below), zero-tolerance clause in the terms that every sign-up agrees to (`TermsNotice`), support email on the legal pages                                                                               |
| Apple 4.8: another login next to Google                                                                                         | Sign in with Apple in the iOS sponsor app (0003)                                                                                                                                                                                                                                                                                                                                                                                          |
| Apple 5.1.1(v) / Play: in-app account deletion + web link                                                                       | Settings → Delete account (0004), `/legal/delete-account`; a sponsor with an App Store / Play subscription is told first that deleting does not cancel it                                                                                                                                                                                                                                                                                 |
| Apple account deletion: revoke Sign in with Apple tokens                                                                        | iOS asks Apple for a fresh code before deleting; the API exchanges and revokes it (`lib/apple-revoke.ts`, needs `APPLE_TEAM_ID/KEY_ID/PRIVATE_KEY`)                                                                                                                                                                                                                                                                                       |
| Apple 5.1.1(i), 5.1.2: privacy policy names every third party, equal protection, retention, how to withdraw consent             | `/legal/privacy`, linked where an account is created (see "Chat translation notice" below)                                                                                                                                                                                                                                                                                                                                                |
| Apple: a purpose text for every permission the binary can ask for (ITMS-90683)                                                  | Sponsor iOS (`app.config.ts`): location (MapLibre) in `infoPlist`; microphone (LiveKit's WebRTC module), camera and photos (receipts) through `expo-image-picker`'s plugin, which would delete a microphone text set elsewhere. Location and microphone texts say the app does not use them. English and Arabic texts in `SPONSOR_IOS_TEXTS` (Arabic through `locales`, InfoPlist.strings). Check with `expo prebuild`, not `expo config` |
| Play background location: prominent disclosure before the permission, with "location" and "when the app is closed"              | `location.backgroundNote` under the consent text in the worker app; same wording in the privacy policy and store description                                                                                                                                                                                                                                                                                                              |
| Play stalkerware: monitoring only of employees, `isMonitoringTool`, persistent notification, own icon, disclosed in the listing | Worker app manifest `android.content.isMonitoringTool = enterprise_management`; location runs as a foreground service with a notification; consent first and withdrawable                                                                                                                                                                                                                                                                 |
| Play foreground services                                                                                                        | Worker app: `location` and `mediaProjection` only, each started by the worker (consent / "Accept")                                                                                                                                                                                                                                                                                                                                        |
| Play special permissions                                                                                                        | `SYSTEM_ALERT_WINDOW` blocked; no `READ_MEDIA_*` (receipts use the system photo picker); location only in the worker app; camera only in the sponsor app                                                                                                                                                                                                                                                                                  |
| Play target API                                                                                                                 | React Native 0.88 targets API 36 (required since 2026-08-31)                                                                                                                                                                                                                                                                                                                                                                              |

## Decisions

- **Subscription payment (Qusai, 2026-12-15):** in-app purchase through Apple
  (iOS) and Google Play Billing (Android). Apple 3.1.1 and Play's payments
  policy require it for a subscription that unlocks in-app features, and
  Jordan has no external-payment exception. One auto-renewing product,
  `STORE_PRODUCT_ID` (default `kafeel_sponsor_monthly`), same id in both
  stores. The app buys with `expo-iap`, attaching the user id
  (appAccountToken / obfuscatedAccountId), sends the store's token to
  `POST /v1/billing/store/purchases`, and finishes the transaction only after
  the API verified it (Apple: signed JWS checked to Apple's root; Google:
  Play Developer API + acknowledge). Renewals, refunds and expiries arrive by
  App Store Server Notifications V2 and Play real-time notifications. Each
  store subscription is one `subscriptions` row (`store`, `storeRef`) whose
  `endsAt` follows the store, so the existing subscription checks work
  unchanged. The card shows price, length, auto-renewal, how to cancel,
  privacy and terms links (Apple 3.1.2), what the subscription includes,
  plus "Restore purchases" and "Manage subscription"; "Subscribe" waits for
  the store's price. The web gateway button shows only in test builds where
  no store is configured: a store build (`*-production` profile,
  `storeBuild` in `variant.ts`) never offers it and says the store is
  unavailable instead. A store build made on EAS refuses to build without an
  `https://` `EXPO_PUBLIC_API_URL`.
- **Admin (Qusai, 2026-12-15):** no separate admin app; admins sign in
  through the sponsor app and land on the admin screens (`appRoles` in
  `apps/mobile/src/lib/variant.ts`). The review notes must say so (Apple 2.3.1:
  no undocumented features).
- **No "unlink", and stopping location sharing (Qusai, 2026-12-24):** the worker
  app runs on a phone that belongs to the sponsor or the office and stays the
  same when the worker changes, so neither app has an "unlink" button, and the
  worker app has no "stop sharing" control. A worker stops by turning off the
  app's location permission in the phone settings; the app then stops its
  background task and everything else keeps working. The consent text carries the
  full disclosure — whose phone it is, that location is collected because the
  device is the sponsor's, that no personal data should be kept on it, and how to
  stop (`CONSENT_TEXT_VERSION` 2026-12-30.1); the privacy page says the same. Per
  Qusai (2026-12-30), the ongoing foreground-service notification now shows only
  a device label ("This device belongs to the sponsor and is linked to their
  account") with no mention of location — the explicit disclosure lives on the
  consent screen and privacy page, and the worker app is an APK outside Google
  Play. A new worker
  signs out, signs up with a new code and gets her own consent screen; the app
  cannot tell when the phone changes hands without that.
- **Open before store submission:** a link now ends only when an account is
  deleted, and the first row of the table counted "ending the link" as the way to
  block an abusive user in chat. Decide on another way before the sponsor app
  goes to the stores. If the worker app ever goes to Google Play, reconsider a
  stop control in the app: Play expects consent to be withdrawable.
- **Chat translation notice (Qusai, 2026-12-30):** the chat no longer says that
  Microsoft or Google translate the messages. The privacy policy names them (and
  Google for listening), and creating an account links to it. **Open before the
  iOS submission:** Apple 5.1.2(i) wants people told clearly, and asked, before
  personal data goes to a third party, "including with third-party AI". A line on
  the sign-up screen would do; a policy link alone may be refused.
- **Google Translate attribution:** its terms ask for Google's name next to every
  translation it made and a mention in the app's store description. The chat
  shows "Google Translate" on those messages; Microsoft only recommends it.
- **Worker app** stays an APK outside the stores (contract), but follows the
  Play rules above so Play Protect does not flag it.

## Left for store submission (not code)

- Reviewer demo account: a sponsor with an active subscription and a linked
  worker, plus review notes explaining the worker app and that staff accounts open
  admin screens.
- Play Console: Data safety, location and foreground-service declarations
  (with a short video), content rating, account-deletion link.
- App Store Connect: App Privacy answers, privacy policy URL, age rating.
