# Storefront

Customer storefront of the global edition (any country, JOD and USD). React 19, TypeScript, Vite 8 and Tailwind CSS 4, with Arabic RTL as the default and English LTR.

## Commands

The commands run in the `web` tooling container. It has no network unless the tooling override is added, which only `npm install` needs.

```sh
docker compose --profile tools run --rm --no-deps web npm test
docker compose --profile tools run --rm --no-deps web npm run lint
docker compose --profile tools run --rm --no-deps web npm run build
docker compose -f compose.yaml -f compose.tooling.yaml --profile tools run --rm --no-deps web npm install
```

## Viewing it locally

Build both apps, then start the API and the preview server. The page is published on `127.0.0.1:5173` only:

```sh
docker compose --profile tools run --rm --no-deps api npm run build
docker compose --profile tools run --rm --no-deps web npx vite build
docker compose --profile app --profile web up -d app storefront
```

Open http://127.0.0.1:5173. Requests to `/api/...` go through Vite's proxy to the `app` container on the internal `front` network. Stop the containers with `docker compose --profile app --profile web stop app storefront`.

## Pages

- `/`: the catalog. The query parameters `q`, `category`, `sort` and `page` match the API.
- `/p/<slug>`: a product.
- Anything else shows the not-found page.

Focus moves to the page title when the page changes.

## Conventions

- **Text:** every visible string comes from `src/i18n/messages.ts`. Both locales must have the same keys, and a unit test checks this. Arabic is the default. The owner reviews and approves all text.
- **Direction:** `LocaleProvider` sets `lang` and `dir` on `<html>`. Use logical utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`), never `left`/`right`.
- **Money:** prices come from the API as integers in the smallest unit (fils or cents) with their currency. Show them with `formatMoney`: three decimals for JOD, two for USD, Latin digits.
- **Lint:** `jsx-a11y` and React rules, and any warning fails the lint.
- **Identity:** the identity is temporary and neutral; the final name, logo and colours are owner decisions before Stage 13. The font is IBM Plex Sans Arabic (OFL 1.1), self-hosted from `@fontsource`.
- **Secrets:** none in this app. Everything here ships to the browser.

## Browser tests (S4.7)

They run against a disposable stack only, never against `store_dev`, because they leave anonymous carts behind:

```sh
P=store-reset-test
docker compose -p $P up -d postgres redis
docker compose -p $P --profile tools run --rm --no-deps api sh -c 'npm run db:deploy && npm run db:seed-demo -- --synthetic && npm run build'
docker compose -p $P --profile tools run --rm --no-deps web sh -c 'npm run build && npm run budget'
docker compose -p $P --profile app --profile web up -d app storefront
docker compose -p $P --profile app --profile web --profile e2e run --rm --no-deps e2e
docker compose -p $P --profile tools --profile app --profile web --profile e2e down -v
```

**Setup:**
- The `e2e` service uses the pinned Playwright image and shares the `storefront` network namespace, so the browser opens `http://localhost:5173`, a secure context that accepts `__Host-` cookies.
- The browser runs as `pwuser`, with a read-only root filesystem and no added capabilities.

**What runs:**
- **Projects:** `mobile` (360 × 740) and `desktop`.
- **Accessibility:** axe checks with the WCAG 2.0–2.2 A and AA rules.
- **Performance:** the `mobile` project throttles the CPU to 4× and the network to 1.6 Mbps with 150 ms latency, then checks LCP < 2.5 s, CLS < 0.1 and INP < 200 ms.
- **Size budget:** `npm run budget` fails above 200 KiB of gzipped JavaScript.

## Staff UI (Stage 9)

The staff screens are a second bundle in this package: `staff.html`, `src/staff/` and `vite.staff.config.ts`. They build to `dist-staff/` and are served on port 5174 by the `staff-ui` service, so the customer bundle never contains staff code and the customer budget check does not include it.

```sh
docker compose --profile tools run --rm --no-deps web npm run build:staff
docker compose --profile app --profile web up -d app storefront staff-ui
```

Open `http://localhost:5174/staff.html`. The page signs in with the staff login, password and authenticator code and keeps the session in the `__Host-store_staff` cookie. A change that needs a fresh code asks for one and then repeats the action. The screens open in Arabic (right to left) and have a language toggle in the header; the choice is kept in `store.staff.locale`. Only the sections the signed-in role may use are shown, and each section starts with one line that says what it is for. The look follows `DESIGN.md` (Lagoon header, Reef actions, white cards, status pills, 44 px targets), shared with the customer app through `src/tokens.css`.

The browser tests also cover the staff screens. Seed a synthetic staff session with `node scripts/seed-e2e-customer.ts --synthetic <customer-token-file> <staff-token-file>` in the API tooling container and pass the file content to the `e2e` service as `E2E_STAFF_TOKEN`; without it the staff tests are skipped.
