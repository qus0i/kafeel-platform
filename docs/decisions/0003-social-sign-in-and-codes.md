# 0003: Google / Apple sign-in, usernames and emailed codes

Date: 2026-12-09 · Status: accepted

Extends 0002. Requested by the product owner: sign in with Google and Apple,
username or email with a password, and Resend for forgotten passwords and other
account emails.

## Decision

- **Password sign-in** takes an email or a username in one field (`@` decides).
  The username is optional at sign-up (Better Auth `username` plugin: 3–30
  characters, letters, digits, `_` and `.`, stored lowercase, unique).
- **Google** (sponsor and worker apps) uses Better Auth's redirect flow in the
  phone's browser through `@better-auth/expo`, so no native Google SDK is
  needed. **Apple** is native Sign in with Apple in the iOS sponsor app only:
  the app sends Apple's ID token, checked against `APPLE_BUNDLE_IDS`. Apple
  requires it on iOS when Google is offered. The worker app is Android-only and
  the admin app has neither.
- **Google/Apple never create accounts implicitly** (`disableImplicitSignUp`).
  The sign-up screen and the worker's join screen send `requestSignUp`; the
  sign-in screen does not, so an unknown Google account is refused there instead
  of silently becoming a sponsor. The join screen sends the invitation code as
  `additionalData.inviteCode`; the same server hook as email sign-up validates
  it and makes the account a linked worker.
- **Linking** a Google/Apple account to an existing account with the same
  email only happens when that account's email was confirmed with a code.
- **Admins are password-only.** An `account.create` hook refuses any Google or
  Apple account for an admin user. 2FA for admins comes later on top of this.
- **Codes, not links.** Password reset and email confirmation use 6-digit
  codes (Better Auth `email-otp`, stored hashed, 10 minutes, 5 tries) instead
  of emailed links, so they work in the apps without deep-link setup. A reset
  ends all the account's sessions. Passwordless sign-in by code and email
  change by code are disabled (`disabledPaths`). Emails are sent in the user's
  language through Resend (`src/lib/mailer.ts`). Without `RESEND_API_KEY` the
  code is printed to the log in development and refused elsewhere.
- Confirming the email is offered (settings banner), not required to sign in.

## Accounts needed before release

Google Cloud OAuth client (Web application) with redirect
`<BETTER_AUTH_URL>/api/auth/callback/google`; Apple Developer account with the
Sign in with Apple capability on the sponsor bundle id; Resend account with a
verified sending domain.
