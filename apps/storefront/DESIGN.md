# DESIGN.md — Storefront visual style

Status: approved by the owner, 2026-12-01. Not yet applied to code. Applies to `apps/storefront` only.

## 1. Direction

A bright, busy Gulf marketplace: a coloured header with a large search box, a row of category links, a grid of promo banners, round category tiles with small offer pills, then dense product grids. Shoppers should feel "lots to browse, easy to find, prices clear".

The layout pattern comes from large regional marketplaces. The look is our own:

- Header colour is **Lagoon** (bright aqua), not yellow (owner choice, 2026-12-01).
- Our own wordmark, our own copy, our own (later) photography.
- No other store's name, logo, colours, fonts, icons or images.

Name idea: the palette is named after the Kuwait coast (lagoon, reef, sand, coral). It needs no imagery to work.

## 2. Release-one rules that limit the design

These come from `docs/architecture/release-v1.5.md` and owner decisions, and win over anything below.

- **KWD only**, 3 decimals (`12.500`), Latin digits in both languages (already `numberingSystem: 'latn'`).
- **No delivery-fee amount and no "free shipping" claim** anywhere (delivery fee is symbolic, not shown, pending Kuwait legal review).
- **No invented offers.** A discount pill, was-price or "sale" badge appears only when the catalogue holds a real previous price. No countdowns, no fake stock urgency. Promo banners carry real content or are not shown.
- Checkout ends in a manual WhatsApp message to Finance. The final button says what happens ("Send order on WhatsApp"); no card-payment styling.
- Fewer than 100 products and few categories at launch: layouts must look full with 4 to 8 categories and 10 to 30 products.
- Arabic is the default (RTL); English is LTR. Every component works in both.

## 3. Colour

Light mode only for release one. Dark mode later, as a separate decision.

| Token | Hex | Role |
|---|---|---|
| `lagoon` | `#3FE0C5` | Header band, active category underline, focus halo fill |
| `lagoon-50` | `#E3FAF5` | Category tile disc, selected chip, soft panels |
| `reef` | `#0A6E66` | Primary action (Add to cart, Checkout), links, focus outline |
| `reef-700` | `#085751` | Primary hover / pressed |
| `coral` | `#D7263D` | Discount pill, sale price, error text |
| `coral-50` | `#FFF1EC` | Error and sale panels |
| `sand` | `#FFB547` | "New" / highlight pill (dark text only) |
| `ink` | `#0A2430` | All main text, prices, header text and icons |
| `subtle` | `#4E5D63` | Secondary text, was-price, captions |
| `line` | `#DCE3E4` | Dividers, card edges (decorative only) |
| `field` | `#7A8A90` | Input and control borders (needs 3:1) |
| `muted` | `#F4F7F7` | Page sections, skeletons, footer |
| `surface` | `#FFFFFF` | Page and card background |
| `success` | `#157F3B` | "In stock", success messages |
| `warning` | `#A85A00` | "Few left" (only when stock data says so) |

Checked contrast (WCAG AA):

| Pair | Ratio |
|---|---|
| ink on lagoon (header) | 9.7 : 1 |
| white on reef (primary button) | 6.1 : 1 |
| white on coral (discount pill) | 5.0 : 1 |
| ink on sand (highlight pill) | 9.1 : 1 |
| subtle on white | 6.8 : 1 |
| reef on lagoon-50 | 5.6 : 1 |
| success / warning on white | 5.1 / 5.1 : 1 |

Rules:

- Text on `lagoon` is always `ink`, never white.
- `coral` means "price is lower" or "something is wrong". Not for decoration.
- One `reef` filled button per view area. Everything else is outline or text.
- Colour is never the only signal: sale = pill text, error = icon + text, stock = words.

## 4. Typography

- Family: **IBM Plex Sans Arabic** for both scripts (already bundled via `@fontsource/ibm-plex-sans-arabic` 5.3.0). Fallback `system-ui, sans-serif`.
- Weights: 400 (text), 600 (labels, product titles), 700 (prices, headings). Adding 700 adds two small woff2 files (Arabic + Latin subsets); keep `font-display: optional` and stay inside the 200 KiB JS budget (fonts do not count toward it, but check page weight).
- Arabic needs more line height than Latin: use the values below for both, they suit Arabic.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 28 / 36 (mobile 22 / 30) | 700 | Banner headline |
| `h1` | 22 / 32 (mobile 20 / 28) | 700 | Page title |
| `h2` | 18 / 28 | 700 | Section title ("Best sellers") |
| `body` | 15 / 24 | 400 | Default text |
| `title-sm` | 14 / 21 | 600 | Product name on card (2 lines max) |
| `caption` | 13 / 20 | 400 | Meta, was-price, helper text |
| `pill` | 12 / 16 | 700 | Badges and pills (minimum size) |
| `price` | 18 / 24 | 700 | Card price |
| `price-lg` | 26 / 32 | 700 | Product page price |

- Inputs are 16px on mobile (stops iOS zoom).
- No letter spacing on Arabic. No all-caps in English (it has no Arabic match).
- Numbers in prices use `font-variant-numeric: tabular-nums` inside lists and the cart.

## 5. Price in KWD

- Format comes from `formatKwd()` (3 decimals, Latin digits). Design only changes how it is shown.
- Card: amount in `price` (ink, 700) and the currency in `caption` size. Both orders come from `formatKwd()` (Arabic puts the currency after the amount, English `KWD 12.500`) (Intl order is kept, not reordered by hand).
- Fils digits (the 3 decimals) may be shown at `caption` size to keep the dinar part readable. Screen readers get the full value in one string.
- When a real previous price exists: current price in `coral`, previous price in `subtle` with a line through, plus a coral pill "-20%" (rounded down). Without a previous price, the price is plain `ink` and no pill.
- Price direction: wrap the amount in `<bdi>` or `dir="ltr"` on the number span so `12.500` never flips in RTL.

## 6. Spacing, radius, shadow, layout

- Base unit 4px. Scale: 4, 8, 12, 16, 24, 32, 48.
- Page max width 1280px; side gutter 16px mobile, 24px tablet, 32px desktop.
- Grid gap: 8px mobile, 12px tablet, 16px desktop.
- Radius: `sm` 6px (inputs, pills), `md` 10px (cards, buttons), `lg` 16px (banners, panels), `full` (category discs, icon buttons, quantity stepper).
- Shadows: almost none. Cards use a 1px `line` border. Only floating things (sticky cart bar, menus, toasts) get `0 4px 16px rgb(10 36 48 / 0.12)`.
- Breakpoints (Tailwind default): base < 640, `sm` 640, `md` 768, `lg` 1024, `xl` 1280.
- Touch targets 44×44 minimum (current rule, kept).

## 7. Components

### 7.1 Header (sticky)

- Full-width `lagoon` band, `ink` text and icons.
- Row 1 (mobile): menu button, wordmark, cart icon with count bubble. Row 2 (mobile): full-width search.
- Desktop (≥ 1024): one row: wordmark, search (grows to fill), language switch, sign in, cart.
- Wordmark: store name in 700 weight, `ink`, plus a simple original mark (a dot or wave). Final logo is an owner decision.
- Cart count bubble: `ink` circle, white 12px number, sits on the cart icon's top-end corner.
- Language switch: text button showing the other language in its own script (the existing `nav.language` text), with `lang` set on it (already done).
- The dev notice (`home.notice`) stays as a thin `muted` strip under the header.

### 7.2 Search

- White field, height 44px (mobile) / 48px (desktop), radius `md`, no border on the lagoon band (the band gives the contrast), 2px `reef` outline on focus.
- Search icon at the inline start; clear (×) at the inline end when there is text.
- Placeholder in `subtle`: "Search products" and its Arabic translation in `messages.ts`. No brand examples in the placeholder.

### 7.3 Category nav row

- White band under the header, 1px `line` bottom border, horizontal scroll on mobile (no wrap), 14px 600 links.
- Active category: 3px `lagoon` bar under the text (inline, not a pill).
- Scroll follows reading direction automatically in RTL; no arrow buttons on mobile, arrows on desktop only if it overflows.

### 7.4 Promo banners

- Grid: mobile one banner full width (swipe carousel with scroll-snap, dots below); desktop 1 large + 2 stacked, radius `lg`.
- Background is a flat token colour (`lagoon-50`, `sand`, `reef` with white text) with one product photo or our own illustration. No stock "sale" art, no other brands' names.
- Headline `display`, one line of support text, one button ("Shop now", translated).
- Banner text must be live text, not inside images (translation and accessibility).
- Banners are only shown when the owner provides real content.

### 7.5 Category tiles

- Round disc 72px (mobile) / 96px (desktop), `lagoon-50` fill, product image or simple icon centred.
- Label under the disc, 13px 600, max 2 lines, centred.
- Optional pill overlapping the disc bottom ("Up to 20% off", translated) only with a real offer in that category.
- Mobile: horizontal scroll row; desktop: one row of up to 8, or wrap.

### 7.6 Product card

- White, 1px `line` border, radius `md`, padding 8px; whole card is one link to the product page (one focusable element plus the add button).
- Image area: square, `muted` background, image `object-fit: contain`. Placeholder when no image: `muted` box with the category icon.
- Top-start corner: optional pill (`sand` "New", or `coral` "-20%").
- Name: `title-sm`, 2-line clamp.
- Price row (section 5).
- Status line in `caption`: "Unavailable" in `subtle` with the card image at 50% opacity; "Few left" in `warning` only from stock data.
- Add button: icon button 36px visual / 44px target, `reef` circle with white "+", at the bottom inline-end. Becomes a quantity stepper after adding (if cart rules allow).
- Grid: 2 columns mobile, 3 at `sm`, 4 at `md`, 5 at `lg`, 6 at `xl`.

### 7.7 Buttons

| Variant | Look | Use |
|---|---|---|
| Primary | `reef` fill, white 600 text, radius `md`, height 48 (44 min) | Add to cart (product page), Checkout, Send order |
| Secondary | white, 1px `reef` border, `reef` text | Continue shopping, Edit |
| Ghost | no border, `ink` text, `muted` on hover | Header actions, sign out |
| Danger text | `coral` text, no fill | Remove from cart |

States: hover darker (`reef-700`), pressed scale 0.98, focus 2px `reef` outline with 2px offset, disabled 40% opacity and `cursor: not-allowed`, busy shows a spinner and keeps width.

### 7.8 Badges and pills

- Height 20px, padding 0 8px, radius `sm`, `pill` text.
- `coral` / white: discount. `sand` / `ink`: new or highlight. `lagoon-50` / `reef`: neutral info ("From supplier", if shown). `muted` / `subtle`: unavailable.

### 7.9 Cart

- Mobile: list of rows (image 64px, name, unit price, stepper, line total, remove), then a sticky bottom bar with the total and the Checkout button (white bar, top shadow, safe-area padding).
- Desktop: list on the start side, summary panel on the end side (`muted` panel, radius `lg`), sticky.
- Quantity stepper: pill shape, `field` border, − / number / +, each 44px target.
- Summary shows subtotal and total only. The delivery fee line is not shown (release-one rule).
- Empty cart: simple illustration-free message plus a Secondary button "Continue shopping".

### 7.10 Forms (sign in, OTP, checkout)

- Label above field, 14px 600. Field 48px, 1px `field` border, radius `sm`, 16px text.
- Error: `coral` text under the field with an icon, field border `coral`, `aria-describedby` linked (current behaviour kept).
- OTP: 6 boxes or one field with `inputmode="numeric"` and `autocomplete="one-time-code"`; digits LTR even in Arabic.

### 7.11 Footer

- `muted` band: store name, links (About, Contact, Policies), "Kuwait only, prices in KWD". No payment-method logos.

## 8. RTL and bilingual rules

- Use logical properties only: `ms-/me-/ps-/pe-/start-/end-`, `text-start`, `border-s`. No `left/right` classes.
- Direction icons (chevrons, back arrows) flip with `rtl:-scale-x-100`. Non-direction icons (cart, search, heart, plus) never flip.
- Numbers, prices, phone numbers, order references, OTP: wrap in `<bdi>` or `dir="ltr"`.
- Horizontal scrollers start at the inline start (right in Arabic) by default; test both.
- English text in Arabic pages (brand names, SKUs) gets `lang="en"`.
- Line clamps and truncation use logical overflow; check that Arabic ascenders/descenders are not clipped (that is why line heights are larger).

## 9. Motion and accessibility

- Transitions 150ms ease-out on colour and transform only. Banner carousel never auto-plays. Everything respects `prefers-reduced-motion`.
- WCAG 2.2 AA is the bar; the existing axe checks in `e2e` stay and must pass with the new colours.
- Visible focus on every control; skip link kept.

## 10. How it maps to code (after approval)

- Replace the temporary `@theme` tokens in `apps/storefront/src/styles.css` with the tokens above (`--color-lagoon`, `--color-reef`, …, `--radius-*`, `--text-*`).
- Add the 700 font weight files.
- Restyle in small steps, one approved step at a time: header + search, category row, product card + grid, product page, cart, forms, footer. Banners and category images wait for real content.
- Each step re-runs the S4.7 browser, axe and budget checks.

## 11. Open owner decisions

1. Header colour: **Lagoon `#3FE0C5` chosen by the owner, 2026-12-01.**
2. Store name and logo (the wordmark uses the placeholder `app.name`).
3. Who supplies banner content and product photos, and when.
4. Whether discounts / previous prices exist in release one at all (if not, pills and sale styling ship hidden).
