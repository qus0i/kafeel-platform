# API modules

The API is a modular monolith. Each module owns its routes, its tables
(`src/db/schema/<module>.ts`) and its jobs, and talks to other modules only
through exported functions.

| Module   | Responsibility                                                                | Stage |
| -------- | ----------------------------------------------------------------------------- | ----- |
| auth     | Sign-up, sign-in, sessions, roles (Better Auth)                               | 2     |
| account  | Deleting one's own account (stores, contract 12.6)                            | 6     |
| links    | Sponsor invites worker by code or link, accept                                | 2     |
| admin    | Numbers, subscribers, suspend/activate, plan price/duration                   | 2     |
| consent  | Location consent and withdrawal, versioned, never deleted                     | 3     |
| location | Receive worker location, return latest to linked sponsor                      | 3     |
| salary   | Salary records and receipt images (R2)                                        | 3     |
| notify   | Push tokens and sending (Expo Push)                                           | 3     |
| chat     | Messages, translation (Azure + Google) and its cache, listening (Gemini)      | 4     |
| screen   | Screen-share session lifecycle and LiveKit tokens                             | 4     |
| billing  | Plans, checkout, gateway webhook; App Store / Play subscriptions (`store.ts`) | 5     |
| releases | Newest build per app, "there is an update" push, `/download/<app>`            | 6     |
| jobs     | Scheduled work on pg-boss                                                     | all   |

Done so far: `auth`, `links`, `admin` (see `docs/decisions/0002-accounts-roles-links.md`),
`consent`, `location`, `salary`, `notify`, `chat` and `screen`.

Location rules (contract 12.4 to 12.6, annex A-8 and C):

- The phone reports every 4 hours; the server keeps at most one point per
  200 minutes per link, and only while the latest consent row is `granted` for
  the current consent text (`CONSENT_TEXT_VERSION` in `packages/shared`).
- Consent rows are append-only. Withdrawal deletes that link's points in the
  same transaction; a sponsor sees nothing unless consent is granted now.
- The worker app asks once per link, full screen. "Not now" is respected; she can
  start later in Settings. The app has no stop control and no "unlink": she stops
  by turning off the app's location permission in the phone settings, and the
  consent text and the privacy page say exactly that (decision 0005). The ongoing
  notification shows only a device label with no mention of location; the full
  disclosure lives on the consent screen and privacy page. The app then stops its
  background task and says once that
  the location is not shared; it never blocks her or keeps asking. The
  withdrawal route stays in the API.
- A new worker on the same phone needs her own account (sign out, then sign up
  with a new code): consent belongs to the link, so she is asked herself.
- Ending a link deletes its points (`onLinkEnded` in `links/events.ts`). Points
  older than 30 days go in the daily `location.purge` job (03:15 Amman).
- Writes for a link lock the link row first, so reports, withdrawal and ending
  the link never interleave.

Rules that every module follows:

- A sponsor only ever reaches a worker with an active link to them: call
  `assertSponsorCanAccessWorker` from `links/service.ts` first.
- The admin module never reads locations, messages or screen sessions. The one
  exception is `chat_reports`: the text of a message a user chose to report
  (App Store 1.2), read through `listReports` in the chat module and kept one
  year (daily `chat.reports.purge`, 03:45 Amman).
- Deleting a worker or their locations is a hard delete.

Salary rules (annex A-3, A-4, 12.6):

- The sponsor's phone asks `POST /v1/salary/receipts` for a signed upload URL,
  sends the JPEG straight to the files Worker (R2), then creates the record with
  the returned key. Only keys under `receipts/<own sponsor id>/` are accepted,
  and each key can be attached once.
- Lists return short-lived signed read URLs; the bucket is never public.
- Issued upload keys wait in `receipt_uploads` until a record claims them;
  images never claimed are deleted by the same job after 24 hours.
- Records stay after the link ends and are deleted with their image two years
  after creation (daily `salary.purge`, 03:30 Amman). The image is deleted
  first, so a failure leaves the record for the next run.

Notification rules:

- Modules announce what happened through `src/lib/events.ts` after their
  transaction commits; `notify` turns those into Expo pushes. A failed push
  never fails the request.
- Text is built per recipient in their own language from `packages/i18n`
  (`notify.*`). A push says that something happened, never a location, a
  receipt or a chat message.
- Phones register with `PUT /v1/notify/tokens` after sign-in and remove the
  token on sign-out; Expo's `DeviceNotRegistered` answer deletes it.

Chat rules (annex A-6, 12.6):

- Text only, up to 2000 characters, 30 messages a minute per user. A sponsor
  chats with a worker only over an active link; a worker only with her current
  sponsor. Admins have no chat route.
- Each message is stored once in the sender's app language. The app shows the
  reader only the translation into their own language, never the original next
  to it (decided 2026-12-30); the sender keeps seeing what they wrote.
  Translations are cached in `chat_translations`. A failed translation shows the
  original marked "not translated" and is retried on the next read.
- `sourceLang` is the sender's app language unless the letters say otherwise
  (`language.ts`): English typed in the Arabic app, Arabic typed in the English
  app. Google's language detection is asked only where the letters leave several
  of our languages open (Luganda typed in the English app, Tigrinya in the
  Arabic one), because on short messages it is often wrong; it is billed by the
  character like translation. Arabic typed in Latin letters is not translated.
- Provider: Azure Translator when it supports both languages, otherwise Google
  (Azure has no Oromo or Twi). Without keys the chat still works, untranslated.
  Google's terms ask for its name next to its translations, so the app shows
  "Google Translate" on those messages (`translatedBy`).
- Listening: `POST .../messages/:id/speech` returns a recording of the text the
  reader sees, made by Gemini TTS (`src/lib/speaker.ts`, `GEMINI_API_KEY`). There
  is no voice for Oromo and Kirundi; `listen` in the message list tells the app
  whether to show the button, so a new language needs no app update. Only
  messages from the other side, 20 a minute per user. Nothing is stored: each
  message has one reader, and their phone keeps the clip while the chat is open.
- New messages reach both sides over Socket.IO (`/realtime`, room `user:<id>`);
  REST stays the source of truth. The push says who wrote, never the text.
- Ending a link deletes its messages.

Screen sharing rules (annex A-6, contract 12.4 b, 12.5):

- The sponsor asks (`POST /v1/screen/workers/:workerId/sessions`); the worker
  gets a push and must accept that one session. Unanswered requests expire after
  `SCREEN_REQUEST_TTL_SECONDS`. One open session per link.
- Accepting returns a LiveKit token that can only publish a screen-share track;
  the sponsor's token can only subscribe. Tokens live 5 minutes (LiveKit renews
  them for connected participants). Rooms are `screen-<session id>`.
- Either side ends it at any time; the API then closes the LiveKit room so the
  stream stops for both. Leaving the viewer ends the session too.
- Nothing is recorded: no egress, and only the session times are stored.
  Ending the link deletes the rows and closes any open room.
- Without `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` new sessions
  answer 503.
- Mobile: the worker app (Android) shares with LiveKit's media-projection
  foreground service; Android shows its own capture prompt and notice. Call
  permissions that `@livekit/react-native` declares (microphone, Bluetooth)
  are blocked in `app.config.ts`.

Billing rules (annex A-7, contract 8.3):

- One gateway, chosen by the client, behind `PaymentGateway` in
  `src/lib/payments.ts`: `createCheckout` returns the gateway's hosted page
  (card details never touch the app or API) and `parseWebhook` verifies the
  gateway's signature. Adding the real gateway is one adapter plus a
  `BILLING_GATEWAY` value.
- `BILLING_GATEWAY=sandbox` serves a signed fake payment page at
  `/v1/billing/sandbox/:id` for testing; it is refused in production.
- `BILLING_GATEWAY=free` is for client trials on staging: `GET /v1/billing/me`
  gives a sponsor without paid time 30 days, with no payment step and no pay
  button in the app. Refused in production, where the rule below stands.
- A payment moves out of `pending` once (webhooks are retried). Success adds the
  plan's duration after the sponsor's current paid time, or from now; the
  amount reported by the gateway must match the payment.
- Access stops by itself at `endsAt`: every check compares with `now()`, so no
  expiry job is needed.
- Without paid time a sponsor can only pay (decided 2026-12-09, no free trial).
  `requireSubscription` (`billing/middleware.ts`, after `requireUser`) answers
  402 `subscription_required` on every other sponsor feature: invitations,
  worker profile, location, salary, chat and screen sharing. Still open to an
  unpaid sponsor: billing, push registration, listing their links and pending
  invitations, revoking an invitation and ending a link. Realtime chat messages
  are not sent to them either, and the `screen.unpaid` job (every minute)
  ends open screen sessions whose sponsor's paid time ran out. Workers are never locked by their sponsor's
  billing. The app sends a 402 back to the sponsor home, which then shows only
  the subscription card.

App update rules (`docs/decisions/0006-app-updates.md`):

- `GET /v1/releases/latest` and `GET /download/:app` are public: the apps ask
  before sign-in. They return a version number and a link, nothing else.
- Publishing, withdrawing and announcing need `RELEASE_TOKEN` as a bearer token
  and answer 503 without it. It is for `apps/mobile/scripts/release.mjs`, never
  for the apps.
- Only builds are registered here. Over-the-air content is EAS Update's; the API
  only sends the notification.
