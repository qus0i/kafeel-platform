# 0002: Accounts, roles and sponsor–worker links

Date: 2026-12-09 · Status: accepted

## Decision

- **Sign-in is email + password for all three roles**, through Better Auth
  (`apps/api/src/modules/auth`). Workers use Android phones, which already need
  a Google account, so an email is available. No SMS (no OTP cost).
- **The role is decided by the server, never by the client.** `users.role` is a
  Better Auth field with `input: false`:
  - public sign-up → `sponsor`;
  - sign-up whose body carries a valid `inviteCode` → `worker`, linked to the
    inviting sponsor in the same request;
  - `admin` only from `create-admin` on the server (`pnpm admin:create` locally,
    `node dist/create-admin.js` in the container).
- **Links.** A sponsor creates an 8-character invitation code (no look-alike
  characters, 7-day expiry, at most 5 pending). The worker enters it in the
  worker app. A worker has at most one active link (partial unique index); a
  sponsor may have several workers. Either side can end a link.
- **One access check.** Every sponsor read of worker data goes through
  `assertSponsorCanAccessWorker` in `modules/links/service.ts`, which answers
  404 (not 403) for a worker who is not actively linked, so ids cannot be
  probed (annex A-8, acceptance test 10).
- **Suspension** is our own `users.suspended_at`, not Better Auth's admin
  plugin. Suspending deletes the user's sessions; sign-in and every API call are
  then refused. We avoid the admin plugin because it ships endpoints such as
  impersonation that would let an admin see worker data (annex A-5).
- **Admin data.** The admin module reads accounts, link counts, subscriptions
  and payments only. `plans`, `subscriptions` and `payments` exist from stage 2
  (owned by billing) so the admin app can show status and set price/duration;
  the gateway fills them in stage 5. Money is stored as integers in the
  currency's minor unit (JOD: fils).

## Consequences

- Better Auth's tables keep its field names (`users`, `sessions`, `accounts`,
  `verifications`, UUID ids). Changing them means changing the adapter config.
- Admin passwords must be at least 12 characters (`create-admin` enforces it).
- **Admin two-factor sign-in (2026-12-16).** Admins add a 6-digit code from an
  authenticator app (TOTP, Better Auth `twoFactor` plugin) after the password.
  Only admins can turn it on and nobody can turn it off through the API.
  `requireUser` answers 403 `two_factor_required` to an admin without it, and
  the app then opens the setup screen (`/admin/security`): password, add Kafeel
  to the app, a first code, then 8 one-time backup codes. That first code signs
  out every other session of the admin. A lost phone: a backup code, or
  `reset-admin-2fa --email` on the server, after which the admin sets it up
  again. Whoever signs in first with the password of an admin who has not set
  it up yet can set it up, so hand over new admin passwords privately and set
  it up right away.
- When a link ends, stage 3 modules (location, salary, consent) must delete the
  worker's data from `endLink` (contract 12.6).
- Password reset needs email sending (Resend), which comes with the server.
