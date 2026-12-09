# Build from the repository root:  docker build -f apps/api/Dockerfile -t kafeel-api .
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter "@kafeel/api..."
RUN pnpm --filter @kafeel/api build
RUN pnpm --filter @kafeel/api deploy --prod --legacy /out
RUN cp -r apps/api/dist /out/dist && mkdir -p apps/api/drizzle && cp -r apps/api/drizzle /out/drizzle

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
COPY --from=build /out/drizzle ./drizzle
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
# Migrations run as a separate one-off command at deploy time: node dist/migrate.js
CMD ["node", "dist/index.js"]
