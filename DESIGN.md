# DESIGN.md: Store visual system

**Status: approved by the owner.** The storefront rules were approved on 2026-12-01 (PR #7). The shared tokens, the staff screens and the owner decisions of 2026-12-07 (PR #31) were added on 2026-12-07. This file is the single source of truth for the look of both bundles in `apps/storefront`: the customer storefront and the staff screens. `apps/storefront/DESIGN.md` now only points here.

Tokens live in `apps/storefront/src/tokens.css` and are shared by both bundles. Section 13 lists the code changes made for the 2026-12-07 decisions.

Section numbers 1 to 11 keep the numbering of the approved storefront file, so earlier records that cite them (for example "section 8" or "7.10") still point to the right place.

## 1. Direction

A bright, busy Gulf marketplace: a coloured header with a large search box, a row of category links, a grid of promo banners, round category tiles with small offer pills, then dense product grids. Shoppers should feel "lots to browse, easy to find, prices clear".

The layout pattern comes from large regional marketplaces. The look is our own:

- Header colour is **Lagoon** (bright aqua), not yellow (owner choice, 2026-12-01).
- Our own wordmark, our own copy, our own (later) photography.
- No other store's name, logo, colours, fonts, icons or images.

The palette is named after the Kuwait coast (lagoon, reef, sand, coral). It needs no imagery to work. The teal direction was confirmed by the owner on 2026-12-07.

The staff screens use the same tokens but stay quiet and dense: colour only for state, no promotional elements (section 12).

## 2. Release-one rules that limit the design

These come from `docs/architecture/release-v1.5.md` and owner decisions, and win over anything below.

- **KWD only**, 3 decimals (`12.500`), Latin digits in both languages (already `numberingSystem: 'latn'`).
- **No delivery-fee amount and no "free shipping" claim** anywhere (delivery fee is symbolic, not shown, pending Kuwait legal review).
- **No invented offers.** A discount pill, was-price or "sale" badge appears only when the catalogue holds a real previous price. No countdowns, no fake stock urgency. Promo banners carry real content or are not shown.
- **No placeholder discounts or fee amounts on any image** (owner, 2026-12-07).
- **No discounts in release one** (owner, 2026-12-07). Discount pills, was-prices, sale prices and offer pills ship hidden; the rules for them below apply only if a later release adds discounts.
- **Promo banners are hidden in release one** until the client supplies the content (owner, 2026-12-07).
- Checkout ends in a manual WhatsApp message to Finance. The final button says what happens ("Send order on WhatsApp"); no card-payment styling.
- Fewer than 100 products and few categories at launch: layouts must look full with 4 to 8 categories and 10 to 30 products.
- Arabic is the default (RTL); English is LTR. Every component works in both.

## 3. Colour

**Light mode only in release one.** Dark mode is not in release one and will be revisited later as a separate decision (owner, 2026-12-07).

| Token | Hex | Role |
|---|---|---|
| `lagoon` | `#3FE0C5` | Header band, staff top bar, active category underline, focus halo fill |
| `lagoon-50` | `#E3FAF5` | Category tile disc, selected chip, status pills, soft panels |
| `reef` | `#0A6E66` | Primary action (Add to cart, Checkout), links, focus outline, selected staff tab |
| `reef-700` | `#085751` | Primary hover / pressed |
| `coral` | `#D7263D` | Discount pill, sale price, error text, invalid borders |
| `coral-50` | `#FFF1EC` | Error and sale panels |
| `sand` | `#FFB547` | "New" / highlight pill (dark text only) |
| `ink` | `#0A2430` | All main text, prices, header text and icons |
| `subtle` | `#4E5D63` | Secondary text, was-price, captions |
| `line` | `#DCE3E4` | Dividers, card edges, table borders (decorative only) |
| `field` | `#7A8A90` | Input and control borders (needs 3:1), never text |
| `muted` | `#F4F7F7` | Page sections, skeletons, footer, table headers |
| `surface` | `#FFFFFF` | Page, card and product photo background |
| `success` | `#157F3B` | "In stock", success messages |
| `warning` | `#A85A00` | "Few left" (only when stock data says so), timers near expiry |

Checked contrast (WCAG AA):

| Pair | Ratio |
|---|---|
| ink on white | 16.1 : 1 |
| ink on lagoon (header, staff bar) | 9.7 : 1 |
| white on reef (primary button) | 6.1 : 1 |
| white on reef-700 (primary hover) | 8.4 : 1 |
| white on coral (discount pill) | 5.0 : 1 |
| coral on white (error text) | 5.0 : 1 |
| coral on coral-50 (error panel) | 4.5 : 1 |
| ink on sand (highlight pill) | 9.1 : 1 |
| subtle on white | 6.8 : 1 |
| reef on lagoon-50 | 5.6 : 1 |
| field on white (control border) | 3.6 : 1 |
| success / warning on white | 5.1 / 5.1 : 1 |

Rules:

- Text on `lagoon` is always `ink`, never white. `lagoon` is 1.7 : 1 on white, so it is never text or a lone boundary on white.
- `coral` means "price is lower" or "something is wrong". Not for decoration. Coral text on `coral-50` sits at the 4.5 minimum, so it is never smaller than body size.
- One `reef` filled button per view area. Everything else is outline or text.
- Colour is never the only signal: sale = pill text, error = icon + text, stock = words, staff state = pill text or the timer label.
- No new colours, gradients or transparency effects without a change to this file.

## 4. Typography

- Family: **IBM Plex Sans Arabic only**, for both scripts and for headings. No separate display face (owner, 2026-12-07). Bundled via `@fontsource/ibm-plex-sans-arabic`, self-hosted with `font-display: optional` and split by `unicode-range`. Fallback `system-ui, sans-serif`.
- Weights: 400 (text), 600 (labels, product titles, buttons), 700 (prices, headings). Page weight is checked with each change; fonts do not count toward the 200 KiB JS budget.
- Arabic needs more line height than Latin: use the values below for both, they suit Arabic.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 28 / 36 (mobile 22 / 30) | 700 | Banner headline, order confirmation heading |
| `h1` | 22 / 32 (mobile 20 / 28) | 700 | Page title |
| `h2` | 18 / 28 | 700 | Section title ("Best sellers"), staff top bar title |
| `body` | **16 / 24** | 400 | Default text (owner, 2026-12-07; was 15 / 24) |
| `title-sm` | 14 / 21 | 600 | Product name on card (2 lines max), labels |
| `caption` | 13 / 20 | 400 | Meta, was-price, helper text, table headers, timestamps |
| `pill` | 12 / 16 | 700 | Badges and pills (minimum size) |
| `price` | 18 / 24 | 700 | Card price |
| `price-lg` | 26 / 32 | 700 | Product page price |

- Body text is 16 px because Arabic glyphs read small at 15 px on a phone. Inputs are 16 px as well (stops iOS zoom).
- Running text keeps 60 to 75 characters per line (`max-w-2xl` for reading content).
- No letter spacing on Arabic. No all-caps in English (it has no Arabic match).
- Numbers in prices use `font-variant-numeric: tabular-nums` inside lists, tables, the cart and timers.

## 5. Price in KWD

- Format comes from `formatKwd()` (3 decimals, Latin digits). Design only changes how it is shown.
- **Digits:** Western digits (`latn`) in both Arabic and English (owner, 2026-12-07). Numbers then match wallet transfer receipts.
- Card: amount in `price` (ink, 700) and the currency in `caption` size. Both orders come from `formatKwd()` (Arabic puts the currency after the amount, English `KWD 12.500`) (Intl order is kept, not reordered by hand).
- Fils digits (the 3 decimals) may be shown at `caption` size to keep the dinar part readable. Screen readers get the full value in one string.
- When a real previous price exists: current price in `coral`, previous price in `subtle` with a line through, plus a coral pill "-20%" (rounded down). Without a previous price, the price is plain `ink` and no pill.
- Price direction: wrap the amount in `<bdi>` or `dir="ltr"` on the number span so `12.500` never flips in RTL.

## 6. Spacing, radius, shadow, layout

- Base unit 4px. Scale: 4, 8, 12, 16, 24, 32, 48. Do not add other steps.
- Page max width 1280px; side gutter 16px mobile, 24px tablet, 32px desktop. Checkout and order pages use `max-w-2xl`, sign-in `max-w-md`.
- Grid gap: 8px mobile, 12px tablet, 16px desktop.
- Radius: `sm` 6px (inputs, pills), `md` 10px (cards, buttons, tables), `lg` 16px (banners, panels, dialogs), `full` (category discs, icon buttons, quantity stepper).
- Shadows: almost none. Cards use a 1px `line` border. Only floating things (sticky cart bar, menus, toasts, dialogs) get `0 4px 16px rgb(10 36 48 / 0.12)`.
- Breakpoints (Tailwind default): base < 640, `sm` 640, `md` 768, `lg` 1024, `xl` 1280.
- Touch targets 44×44 minimum, in both bundles.

## 7. Components

### 7.1 Header (sticky)

- Full-width `lagoon` band, `ink` text and icons.
- Row 1 (mobile): menu button, wordmark, cart icon with count bubble. Row 2 (mobile): full-width search.
- Desktop (≥ 1024): one row: wordmark, search (grows to fill), language switch, sign in, cart.
- Wordmark: the text placeholder `app.name` in 700 weight, `ink`. The store name and logo are deferred until the client provides them (owner, 2026-12-07); until then no mark is drawn.
- Cart count bubble: `ink` circle, white 12px number, sits on the cart icon's top-end corner.
- Language switch: text button showing the other language in its own script (the existing `nav.language` text), with `lang` set on it.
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
- Banners are only shown when the client provides real content. Until then they are hidden (owner, 2026-12-07).

### 7.5 Category tiles

- Round disc 72px (mobile) / 96px (desktop), `lagoon-50` fill, product image or simple icon centred.
- Label under the disc, 13px 600, max 2 lines, centred.
- Optional pill overlapping the disc bottom ("Up to 20% off", translated) only with a real offer in that category.
- Mobile: horizontal scroll row; desktop: one row of up to 8, or wrap.

### 7.6 Product card

- White, 1px `line` border, radius `md`, padding 8px; whole card is one link to the product page (one focusable element plus the add button).
- Image area: square, `surface` background, no shadow, image `object-fit: contain` (section 9.1). Placeholder when no image: `muted` box with the category icon.
- Top-start corner: optional pill (`sand` "New", or `coral` "-20%").
- Name: `title-sm`, 2-line clamp.
- Price row (section 5).
- Status line in `caption`: "Unavailable" in `subtle` with the card image at 50% opacity; "Few left" in `warning` only from stock data.
- Add button: icon button 36px visual / 44px target, `reef` circle with white "+", at the bottom inline-end. Becomes a quantity stepper after adding (if cart rules allow).
- Grid: 2 columns mobile, 3 at `sm`, 4 at `md`, 5 at `lg`, 6 at `xl`.

### 7.7 Buttons

| Variant | Look | Use |
|---|---|---|
| Primary | `reef` fill, white 600 text, radius `md`, height 48 (44 min) | Add to cart (product page), Checkout, Send order, the main staff action |
| Secondary | white, 1px `reef` border, `reef` text | Continue shopping, Edit |
| Ghost | no border, `ink` text, `muted` on hover | Header actions, sign out |
| Danger text | `coral` text, no fill; on staff screens a 1 px `coral` border too (class `danger`), `muted` on hover (coral on `coral-50` measures 4.49 : 1 and fails axe) | Remove from cart, destructive staff actions such as Delete in the product list |

States: hover darker (`reef-700`), pressed scale 0.98, focus 2px `reef` outline with 2px offset, disabled 40% opacity with no hover and `cursor: not-allowed`, busy shows a spinner and keeps width. These states are the same in both bundles.

### 7.8 Badges and pills

- Height 20px, padding 0 8px, radius `sm`, `pill` text.
- `coral` / white: discount. `sand` / `ink`: new or highlight. `lagoon-50` / `reef`: neutral info ("From supplier", if shown) and staff status. `muted` / `subtle`: unavailable.

### 7.9 Cart

- Mobile: list of rows (image 64px, name, unit price, stepper, line total, remove), then a sticky bottom bar with the total and the Checkout button (white bar, top shadow, safe-area padding).
- Desktop: list on the start side, summary panel on the end side (`muted` panel, radius `lg`), sticky.
- Quantity stepper: pill shape, `field` border, − / number / +, each 44px target.
- Summary shows subtotal and total only. The delivery fee line is not shown (release-one rule).
- Empty cart: simple illustration-free message plus a Secondary button "Continue shopping".

### 7.10 Forms (sign in, OTP, checkout, staff forms)

- Label above field, 14px 600. Field 48px, 1px `field` border, radius `sm`, 16px text.
- Error: `coral` text under the field with an icon, field border `coral`, `aria-describedby` linked.
- OTP: 6 boxes or one field with `inputmode="numeric"` and `autocomplete="one-time-code"`; digits LTR even in Arabic.

### 7.11 Footer

- `muted` band: store name, links (About, Contact, Policies), "Kuwait only, prices in KWD". No payment-method logos.

## 8. RTL and bilingual rules

- Use logical properties only: `ms-/me-/ps-/pe-/start-/end-`, `text-start`, `border-s` (in plain CSS: `margin-inline`, `inset-inline-start`). No `left/right`.
- Direction icons (chevrons, back arrows) flip with `rtl:-scale-x-100`. Non-direction icons (cart, search, heart, plus) never flip.
- Numbers, prices, phone numbers, order references, transfer references, SKUs, OTP: wrap in `<bdi>` or `dir="ltr"`.
- Horizontal scrollers start at the inline start (right in Arabic) by default; test both.
- English text in Arabic pages (brand names, SKUs) gets `lang="en"`.
- Line clamps and truncation use logical overflow; check that Arabic ascenders/descenders are not clipped (that is why line heights are larger).

## 9. Imagery, icons, motion and accessibility

### 9.1 Product photos

Owner decision, 2026-12-07:

- Square, on a `surface` (white) background, with no drop shadow.
- The same crop everywhere: card, cart row and product page.
- The client supplies the photos. Until they arrive, the `muted` placeholder from 7.6 is used.
- No placeholder discounts, prices or fee amounts drawn on any image.

### 9.2 Icons

- Inline SVG, 24 px, 1.5 px stroke, `currentColor`. No icon font and no emoji as icons.
- Keep the current hand-made icons. Adopt one open-source set only if more than about ten icons are needed, as a separate decision.

### 9.3 Motion and accessibility

- Transitions 150ms ease-out on colour and transform only. Banner carousel never auto-plays. Everything respects `prefers-reduced-motion`.
- WCAG 2.2 AA is the bar; the axe checks in `e2e` cover storefront and staff screens and must pass.
- Visible focus on every control; skip link kept.

## 10. How it maps to code

- Tokens are in the `@theme` block of `apps/storefront/src/tokens.css`, shared by the storefront and staff bundles. Pages use token names, never raw values.
- Restyling happens in small steps, one approved step at a time. Each step re-runs the browser, axe and budget checks, including a 360 px width.
- Banners, category images and the logo wait for real content from the client.

## 11. Owner decisions

1. Header colour: **Lagoon `#3FE0C5`, chosen 2026-12-01.** Closed.
2. Store name and logo: **deferred until the client provides them** (2026-12-07). The text placeholder stays.
3. Banner content: **the client supplies it; banners stay hidden until then** (2026-12-07). Product photos are closed (section 9.1).
4. Discounts: **none in release one** (2026-12-07). Pills, was-prices and sale styling ship hidden.

No design decision is open. The store name and logo wait for the client (item 2).

## 12. Staff screens

The staff dashboard is a work tool for Finance, Sales, the warehouse and the owner. It uses the same tokens, type, spacing and states as the storefront, with these rules:

- **Top bar:** sticky `lagoon` bar with `ink` text and the title "Store staff". Tabs sit below it on `surface`; the selected tab has a 2 px `reef` underline.
- **Cards and panels:** `surface` background, `line` border, radius `md`, 16 px padding.
- **Tables:** inside the scroll region (`TableScroll`), so a wide table scrolls and the page does not. Header row in `muted` with `caption` size. Rows divided by `line`. Numbers aligned to the end with tabular figures.
- **Status:** `lagoon-50` / `reef` pills with text. Errors use `coral-50` with `coral` text and `role="alert"`; success uses plain `success` text.
- **Destructive actions** always go through the "Are you sure?" confirmation.
- **Not used in staff:** banners, offer pills, product grids or decoration.

## 13. Code changes from the 2026-12-07 decisions

Applied on branch `design/apply-tokens`, one commit each, with checks at 360 px and axe:

1. `--text-body` from 15 px (`0.9375rem`) to 16 px (`1rem`).
2. Product image areas (`CatalogPage`, `ProductPage`) from `bg-muted` to `bg-surface` when a photo exists; `muted` stays only for the no-image placeholder and the cart row placeholder.
3. Role aliases of the existing tokens: `--color-primary` = `reef`, `--color-accent` = `lagoon`, `--color-danger` = `coral`. New code uses the role names; the old names keep working.
4. The focus ring (2 px `primary` outline, 2 px offset) and the disabled button state (40% opacity, not-allowed cursor) are defined once in the base layer of `tokens.css`, shared by both bundles. Component utilities may still adjust the offset where an outline would be clipped.

## Not used

- **Effects:** decorative gradients, glass or blur effects, gradient text.
- **Layout:** every section centred, and rows of three identical feature cards.
- **Colour:** a second primary colour, or colour without a text label for a state.
- **Themes:** dark mode in release one.
