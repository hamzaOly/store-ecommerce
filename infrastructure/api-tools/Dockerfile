FROM docker.io/library/node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4

RUN npm install -g npm@12.2.3 \
 && npm cache clean --force \
 && npm --version

RUN mkdir /home/node/images \
 && chown node:node /home/node/images
