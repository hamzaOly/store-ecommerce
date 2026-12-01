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

## Conventions

- **Text:** every visible string comes from `src/i18n/messages.ts`. Both locales must have the same keys, and a unit test checks this. Arabic is the default. The owner reviews and approves all text.
- **Direction:** `LocaleProvider` sets `lang` and `dir` on `<html>`. Use logical utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`), never `left`/`right`.
- **Money:** prices come from the API as integer fils. Show them with `formatKwd`: three decimals, Latin digits.
- **Lint:** `jsx-a11y` and React rules, and any warning fails the lint.
- **Identity:** the identity is temporary and neutral; the final name, logo and colours are owner decisions before Stage 13. The font is IBM Plex Sans Arabic (OFL 1.1), self-hosted from `@fontsource`.
- **Secrets:** none in this app. Everything here ships to the browser.
