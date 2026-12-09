# 0001: One monorepo, one Expo app with three variants

Date: 2026-12-09 · Status: accepted

## Decision

- All application code lives in this repository: `apps/mobile`, `apps/api`,
  `apps/files-worker` and shared `packages/*`, managed with pnpm workspaces and
  Turborepo. Server setup lives in the separate `kafeel-infra` repository.
- One Expo app builds three apps (sponsor, worker, admin) selected by
  `APP_VARIANT` at build time. Sponsor and worker share chat, salary, languages
  and sign-in, so one codebase avoids triple maintenance.
- Native modules that only the worker app needs (background location, screen
  capture) are added only to the worker variant, so the sponsor app's store
  review is not affected by them.
- API: Node.js 22, Hono, Zod, Drizzle on PostgreSQL 17, Socket.IO for real
  time, pg-boss for scheduled jobs (no Redis), Better Auth for sign-in.
- TypeScript everywhere, pinned to the version the Expo SDK supports (6.0.x).
- Biome for lint and format across the whole repo, instead of ESLint + Prettier.
- `node-linker=hoisted` in `.npmrc`, because React Native's Metro bundler is
  most reliable with a flat `node_modules`.

## Consequences

- Switching variant on a running dev server needs `expo start --clear`, since
  Metro caches the app config. The `start:*` scripts already pass `--clear`.
- There are no `*-development` EAS profiles yet: until a native module outside
  Expo Go is needed, Expo Go is enough. When the worker's background location
  or screen capture arrives, add `expo-dev-client` (via `npx expo install`)
  together with the development profiles.
- Adding a new decision: copy this file as `000N-short-title.md`.
