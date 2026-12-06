# syntax=docker/dockerfile:1.7
# Poddn worker image. Build context is the REPO ROOT (the worker bundles packages/core):
#   docker build -f services/worker/Dockerfile -t poddn-worker .
FROM node:22-slim AS base
WORKDIR /app
ENV npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false

# Manifests only, so dependency layers cache across source changes. Every workspace's
# package.json is copied because package-lock.json references all of them.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY services/worker/package.json services/worker/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/

FROM manifests AS build
RUN npm ci --workspace @poddn/worker --include-workspace-root=false
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY services/worker services/worker
RUN npm run build --workspace @poddn/worker

FROM manifests AS prod-deps
RUN npm ci --workspace @poddn/worker --include-workspace-root=false --omit=dev \
  && rm -rf node_modules/@poddn   # workspace symlinks; @poddn/core is bundled into dist

FROM node:22-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/services/worker/dist ./dist
COPY services/worker/package.json ./package.json
# Fonts for share videos (frame text and burned-in captions).
COPY services/worker/assets ./assets
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist/index.js"]
