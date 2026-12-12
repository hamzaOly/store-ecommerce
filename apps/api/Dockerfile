# syntax=docker/dockerfile:1
FROM docker.io/library/node:24.24.0-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends --only-upgrade libc6 libc-bin libc-l10n locales \
 && find /var/lib/apt/lists -type f -delete
RUN npm install -g npm@12.2.3 && npm cache clean --force
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY nest-cli.json tsconfig.json tsconfig.build.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

FROM build AS migrate
ENV HOME=/tmp
COPY scripts/verify-migrations.ts ./scripts/verify-migrations.ts
RUN rm -r /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER 1000:1000
CMD ["sh", "-c", "node scripts/verify-migrations.ts && exec node_modules/.bin/prisma migrate deploy"]

FROM base AS deps
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --omit=optional && npm cache clean --force

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /app/dist ./dist
COPY --chown=root:root package.json ./
RUN rm -r /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
 && mkdir -p /data/images /data/evidence && chown 1000:1000 /data/images /data/evidence
USER 1000:1000
EXPOSE 3000
CMD ["node", "dist/main.js"]
