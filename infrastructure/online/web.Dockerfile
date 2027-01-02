# syntax=docker/dockerfile:1
FROM docker.io/library/node:24.24.0-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS build
RUN npm install -g npm@12.2.3 && npm cache clean --force
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html staff.html tsconfig.json vite.config.ts vite.staff.config.ts playwright.config.ts ./
COPY src ./src
COPY e2e ./e2e
RUN npm run build && npm run build:staff

FROM docker.io/library/caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY --from=build --chown=root:root /app/dist /srv/storefront
COPY --from=build --chown=root:root /app/dist-staff /srv/staff
