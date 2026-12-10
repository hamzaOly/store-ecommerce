# syntax=docker/dockerfile:1
FROM docker.io/library/node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4 AS base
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
USER 1000:1000
CMD ["npm", "run", "db:deploy"]

FROM base AS deps
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --omit=optional && npm cache clean --force

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /app/dist ./dist
COPY --chown=root:root package.json ./
RUN mkdir -p /data/images /data/evidence && chown 1000:1000 /data/images /data/evidence
USER 1000:1000
EXPOSE 3000
CMD ["node", "dist/main.js"]
