FROM docker.io/library/node:24.24.0-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7

RUN npm install -g npm@12.2.3 \
 && npm cache clean --force \
 && npm --version

RUN mkdir /home/node/images /home/node/evidence \
 && chown node:node /home/node/images /home/node/evidence
