# Build from the repo root: docker build -f apps/server/Dockerfile .
# tsup inlines the @thebingofi/* workspace packages, so the runtime image only needs dist/ plus the third-party
# production dependencies (pg, socket.io, viem).
FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages ./packages
COPY apps/server ./apps/server
RUN pnpm install --frozen-lockfile --filter @thebingofi/server... \
 && pnpm --filter @thebingofi/server build \
 && pnpm --filter @thebingofi/server deploy --prod --legacy /out \
 && rm -rf /out/node_modules/@thebingofi /out/src

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3001
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /out/dist ./dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:3001/health >/dev/null || exit 1
CMD ["node", "--enable-source-maps", "dist/index.js"]
