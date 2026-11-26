# Store API

NestJS 12 (ESM) application for the Store release-one backend. Local synthetic development only; see the repository root `AGENTS.md`, `docs/architecture/release-v1.5.md` and `docs/architecture/verification.md`.

Commands run inside the toolchain container from the repository root, for example:

```bash
docker compose --profile tools run --rm --no-deps api npm test
```

Dependency installation needs the tooling override (`-f compose.yaml -f compose.tooling.yaml`). Versions are pinned exactly (`.npmrc` `save-exact=true`) and the lockfile is committed.
