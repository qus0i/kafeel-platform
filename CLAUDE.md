# Working in kafeel-platform

Read `README.md` and `docs/decisions/` first. `apps/mobile/AGENTS.md` has
Expo-specific rules (use `npx expo install`, Expo Router in `src/app/`).

- pnpm workspaces + Turborepo. Before finishing any change run:
  `pnpm lint && pnpm typecheck && pnpm test`.
- API modules follow `apps/api/src/modules/README.md`. Each module owns its
  routes, its tables in `src/db/schema/<module>.ts` and its jobs.
- Shared request/response schemas go in `packages/shared` so app and API agree.
- All UI text goes through `packages/i18n`; Arabic (`ar`) is the reference and
  other languages must have the same keys (a test enforces this). Layouts must
  work right-to-left.
- Never commit secrets, real customer data, or client/commercial details.
  This repository may be public.
