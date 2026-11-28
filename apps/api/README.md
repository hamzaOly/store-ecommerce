# Store API

NestJS 12 (ESM) application for the Store release-one backend. Local synthetic development only; see the repository root `AGENTS.md`, `docs/architecture/release-v1.5.md` and `docs/architecture/verification.md`.

Commands run inside the toolchain container from the repository root, for example:

```bash
docker compose --profile tools run --rm --no-deps api npm test
```

Dependency installation needs the tooling override (`-f compose.yaml -f compose.tooling.yaml`). Versions are pinned exactly (`.npmrc` `save-exact=true`) and the lockfile is committed.

## Database migrations

- Apply: `npm run db:deploy`; drift check through the shadow database: `npm run db:check`; privilege tests as `store_app`: `npm run test:db`.
- `npm run db:deploy` first runs `npm run db:verify-migrations`, which compares each `migration.sql` SHA-256 with `prisma/migration-checksums.txt` and with `app._prisma_migrations` (as `store_migrator`); any mismatch stops the deploy.
- Every new migration adds one line `<migration_name> <sha256>` at the end of `prisma/migration-checksums.txt` in the same commit; existing lines are never changed.
- Applied migrations are never edited; every change is a new migration.
- Do not use `prisma migrate reset` or `prisma migrate dev`: `store_migrator` has no `CREATE` on the database, so a reset drops schema `app` and cannot recreate it. Reset a local synthetic database with `infrastructure/postgres/reset-app-schema.sh <compose-project>` from the repository root.
