FROM docker.io/library/postgres:18.7-trixie@sha256:c699303802144847d238196173655dbbecf7a96aeca1565f2b02eb671a1f0b6b
RUN apt-get update \
 && apt-get install -y --no-install-recommends age=1.2.1-1+b5 \
 && find /var/lib/apt/lists -type f -delete
COPY backup.sh restore-drill.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/backup.sh /usr/local/bin/restore-drill.sh
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/backup.sh"]
