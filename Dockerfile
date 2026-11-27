# syntax=docker/dockerfile:1
# One image, three jobs, chosen by the command:
#   api      (default)  node_modules/.bin/tsx server/index.ts
#   worker              node_modules/.bin/tsx server/worker.ts
#   migrate  (target)   prisma migrate deploy   -> docker build --target migrate
# Migrations never run at boot: they are a separate one-off job (see docs/DEPLOY.md).
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-slim AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false

# Everything needed to build: dev dependencies, generated Prisma client, built web app.
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

# Production dependencies only. The server runs TypeScript through tsx, which is a dev dependency in package.json, so it is
# added here at the exact version the lockfile pins (moving tsx to "dependencies" would let this line go).
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
 && npm install --no-save --omit=dev --no-audit "tsx@$(node -p "require('./package-lock.json').packages['node_modules/tsx'].version")" \
 && npm cache clean --force

# One-off job: apply migrations. Has the Prisma CLI (a dev dependency), so it uses the full dependency set.
FROM build AS migrate
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM base AS runtime
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
# ffmpeg turns a patient's WhatsApp voice note (Ogg/Opus) into the WAV that speech-to-text accepts.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/tsconfig.json ./
COPY --from=build /app/packages ./packages
COPY --from=build /app/server ./server
COPY --from=build /app/dist ./dist
# Test files and scripts that need dev tooling are not needed at runtime.
RUN find server -name '*.test.ts' -delete && rm -rf server/test
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "server/index.ts"]
