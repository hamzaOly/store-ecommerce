FROM docker.io/library/golang:1.26.12-trixie@sha256:a4e5273a163a48d467ecdf092c9c56e64c3c5d239912fd283b6185c7876da915 AS age
ENV CGO_ENABLED=0
RUN go install -trimpath -ldflags "-X main.Version=v1.4.0" filippo.io/age/cmd/age@v1.4.0 \
 && go install -trimpath -ldflags "-X main.Version=v1.4.0" filippo.io/age/cmd/age-keygen@v1.4.0

FROM docker.io/library/postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
RUN apt-get update \
 && apt-get install -y --no-install-recommends --only-upgrade openssl libssl3t64 openssl-provider-legacy libc6 libc-bin libc-l10n locales \
 && find /var/lib/apt/lists -type f -delete
COPY --from=age /go/bin/age /go/bin/age-keygen /usr/local/bin/
COPY backup.sh restore-drill.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/backup.sh /usr/local/bin/restore-drill.sh
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/backup.sh"]
