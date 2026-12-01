# Storefront

Customer storefront for release one (Kuwait only, KWD). React 19, TypeScript, Vite 8 and Tailwind CSS 4, with Arabic RTL as the default and English LTR.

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
- **Money:** prices come from the API as integer fils. Show them with `formatKwd`: three decimals, Latin digits.
- **Lint:** `jsx-a11y` and React rules, and any warning fails the lint.
- **Identity:** the identity is temporary and neutral; the final name, logo and colours are owner decisions before Stage 13. The font is IBM Plex Sans Arabic (OFL 1.1), self-hosted from `@fontsource`.
- **Secrets:** none in this app. Everything here ships to the browser.
