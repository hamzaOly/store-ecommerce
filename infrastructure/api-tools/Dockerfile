# Stage 2 development toolchain image (decision D2, L10 finding fix).
# Base: Node.js 24.22.3 LTS on trixie-slim, pinned by index digest.
FROM docker.io/library/node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4

# The npm bundled with this image carries undici 6.28.0 and brace-expansion
# 5.0.9 (High findings with fixes). npm 12.2.3 bundles fixed versions.
RUN npm install -g npm@12.2.3 \
 && npm cache clean --force \
 && npm --version
