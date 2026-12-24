# kafeel-platform

Code for the Kafeel platform: two mobile apps (sponsor, worker; admins sign in through the sponsor app) built
from one Expo codebase, the API, and a Cloudflare Worker for private files.
`kafeel` is a working name.

```
apps/
  mobile/        Expo app, 2 variants via APP_VARIANT: sponsor (also admin), worker
  api/           Hono + Drizzle + Socket.IO + pg-boss on Node.js 22
  files-worker/  Cloudflare Worker in front of R2 (receipt images)
packages/
  shared/        Zod schemas, types and constants used by app and API
  i18n/          UI text per language (Arabic is the reference)
  ui/            Colours, spacing and shared UI pieces
docs/            Decision records, test builds, sending updates
```

Server setup (Docker Compose, Caddy, LiveKit, backups) is in the separate
`kafeel-infra` repository.

## Requirements

- Node.js 22 (see `.nvmrc`) and pnpm 10: `corepack enable`
- Docker Desktop, for the local database
- Expo Go on your phone, or an Android emulator

## First run

```bash
pnpm install
pnpm db:up                                  # Postgres 17 + LiveKit (dev mode) in Docker
cp apps/api/.env.example apps/api/.env
pnpm --filter @kafeel/api dev               # API on http://localhost:3000/health
```

In a second terminal, start one of the apps:

```bash
cp apps/mobile/.env.example apps/mobile/.env.local
pnpm --filter @kafeel/mobile start:sponsor  # or start:worker
```

The sponsor app (map) and the
worker app (background location) use native modules, so they need a
development build instead of Expo Go, made once per phone:
`eas build --profile sponsor-development` or
`eas build --profile worker-development -p android`. In a browser the map is
replaced by an "open in maps" button.
On a real phone, set `EXPO_PUBLIC_API_URL` in
`apps/mobile/.env.local` to your computer's LAN IP (for example
`http://192.168.1.20:3000`), not `localhost`. The home screen shows which app
variant is running and whether it can reach the API.

## Everyday commands

| Command          | What it does                |
| ---------------- | --------------------------- |
| `pnpm lint`      | Biome lint + format check   |
| `pnpm format`    | Fix formatting              |
| `pnpm typecheck` | TypeScript in every package |
| `pnpm test`      | Vitest in every package     |
| `pnpm db:down`   | Stop the local database     |

Fill the local database with made-up accounts (admin `admin@example.com`,
password `password123`): `pnpm --filter @kafeel/api db:seed`. Then
`pnpm --filter @kafeel/mobile start:sponsor` and sign in as the admin.

Create an admin account (it signs in through the sponsor app):
`pnpm --filter @kafeel/api admin:create --email you@example.com --name "Admin"`.

API integration tests need a throwaway database: create `kafeel_test` in the
local Postgres and set `TEST_DATABASE_URL` (see `apps/api/.env.example`).
Without it, those tests are skipped.

Sign-in with Google, Apple, emailed reset codes: see
`docs/decisions/0003-social-sign-in-and-codes.md` and the variables in
`apps/api/.env.example`. Locally, without Resend, the codes appear in the API log.

Push notifications need the Expo project id (`EAS_PROJECT_IDS` in
`apps/mobile/app.config.ts`, from `eas init`; see `docs/test-builds.md`) and, for Android, a Firebase project with both Android apps
(sponsor and worker package names): upload its `google-services.json` as the EAS
file environment variable `GOOGLE_SERVICES_JSON` (never commit it) and the FCM
service-account key with `eas credentials`. Without them the apps run normally and simply do not
register for pushes.

People who already have the apps get changes over the air, or are asked for a new
build when the native part changed: `docs/app-updates.md`. When `pnpm test` says
"The native part changed", that guide explains what to do.

Salary receipts go through the files Worker. To try them locally, run it next
to the API with a shared key:

```bash
echo "FILES_SIGNING_KEY=$(openssl rand -base64 24)" > apps/files-worker/.dev.vars
pnpm --filter @kafeel/files-worker dev       # http://127.0.0.1:8787, local R2
```

and set `FILES_URL=http://127.0.0.1:8787` plus the same `FILES_SIGNING_KEY` in
`apps/api/.env`. Without them the API answers `503 files_unavailable` to
receipt uploads; salaries without a receipt still work.

Database changes: edit `apps/api/src/db/schema/*`, then
`pnpm --filter @kafeel/api db:generate` and commit the generated SQL in
`apps/api/drizzle/`.

## Rules

- No secrets in the repository. Real values go in `.env` files (ignored by git),
  GitHub Actions secrets, or `wrangler secret put`.
- Every change goes through a pull request; CI must pass before merge.
