# DESIGN.md: Store visual system

**Status: approved by the owner.** The storefront rules were approved on 2026-12-01 (PR #7). The shared tokens, the staff screens and the owner decisions of 2026-12-07 (PR #31) were added on 2026-12-07. This file is the single source of truth for the look of both bundles in `apps/storefront`: the customer storefront and the staff screens. `apps/storefront/DESIGN.md` now only points here.

**Storefront restyle of 2026-12-22 ("Orcase shop"): adopted by Claude, pending owner review.** On 2026-12-22 the owner allowed this file to change so the storefront could move to a cleaner look, and named the store "Orcase shop". Sections 1, 3, 4, 6, 7 and 11 were updated for it; section 14 lists the decisions and the code changes. The release-one rules of section 2, the palette, the font, Western digits, RTL and light mode only did not change. The staff screens followed on 2026-12-28 (section 15).

Tokens live in `apps/storefront/src/tokens.css` and are shared by both bundles. Section 13 lists the code changes made for the 2026-12-07 decisions.

Section numbers 1 to 11 keep the numbering of the approved storefront file, so earlier records that cite them (for example "section 8" or "7.10") still point to the right place.

## 1. Direction

A clean, airy storefront (2026-12-22): a white header with the **Orcase shop** wordmark and a rounded search field, a thin category row, large rounded product photos with plenty of white space, bold page titles and pill-shaped buttons. Shoppers should feel "calm, modern, easy to find, prices clear".

The layout pattern follows common modern fashion and lifestyle storefronts. The look is our own:

- White header with a 1 px `line` edge (2026-12-22; it replaces the Lagoon header band chosen on 2026-12-01). Lagoon stays as an accent.
- Our own wordmark, our own copy, our own (later) photography.
- No other store's name, logo, colours, fonts, icons or images.

Earlier direction (2026-12-01 to 2026-12-21, kept for the record): a bright, busy Gulf marketplace with a Lagoon header band, promo banner grid, round category tiles and dense product grids.

The palette is named after the sea (lagoon, reef, sand, coral). It needs no imagery to work. The teal direction was confirmed by the owner on 2026-12-07.

The staff screens use the same tokens but stay quiet and dense: colour only for state, no promotional elements (section 12).

## 2. Release-one rules that limit the design

These come from `docs/architecture/release-v1.5.md` and owner decisions, and win over anything below.

- **JOD and USD**: 3 decimals for dinars (`12.500`), 2 for dollars (`17.63`), Latin digits in both languages (`numberingSystem: 'latn'`).
- **No delivery-fee amount and no "free shipping" claim** anywhere (inside Jordan the carrier collects it; abroad it is agreed on WhatsApp).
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
| `lagoon` | `#3FE0C5` | Not used since 2026-12-28 (storefront header band until 2026-12-21, staff top bar until 2026-12-28) |
| `lagoon-50` | `#E3FAF5` | Not used since 2026-12-28 (staff status pills until then) |
| `reef` | `#0A6E66` | No component uses it since 2026-12-28. It stays the `primary` alias of the shared focus outline, which both bundles override with `ink` (staff primary, links and tab until 2026-12-28) |
| `reef-700` | `#085751` | Not used since 2026-12-28 (staff primary hover until then) |
| `gold` | `#A8843F` | Accent lines: active category bar, card hover border, fee notice edge (2026-12-22), selected staff tab, staff notice edge (2026-12-28) |
| `gold-700` | `#7D5F28` | Accent text (wordmark "shop", back links, staff status pills), primary hover fill, selected option border, staff tab hover |
| `gold-50` | `#F7F1E3` | Storefront selected option fill, fee notice panel |
| `coral` | `#D7263D` | Discount pill, sale price, error text, invalid borders |
| `coral-50` | `#FFF1EC` | Error and sale panels |
| `sand` | `#FFB547` | "New" / highlight pill (dark text only) |
| `ink` | `#0A2430` | All main text, prices, header text and icons |
| `subtle` | `#4E5D63` | Secondary text, was-price, captions |
| `line` | `#DCE3E4` | Dividers, card edges, table borders (decorative only) |
| `field` | `#7A8A90` | Input and control borders (needs 3:1), never text |
| `muted` | `#F4F7F7` | Search field fill, page sections, skeletons, footer, table headers |
| `surface` | `#FFFFFF` | Page, card and product photo background |
| `success` | `#157F3B` | "In stock", success messages |
| `warning` | `#A85A00` | "Few left" (only when stock data says so), timers near expiry |

Checked contrast (WCAG AA):

| Pair | Ratio |
|---|---|
| ink on white | 16.1 : 1 |
| ink on lagoon (header until 2026-12-21, staff bar until 2026-12-28) | 9.7 : 1 |
| gold-700 on gold-50 (staff status pill) | 5.3 : 1 |
| white on reef (primary button) | 6.1 : 1 |
| white on reef-700 (primary hover) | 8.4 : 1 |
| white on coral (discount pill) | 5.0 : 1 |
| coral on white (error text) | 5.0 : 1 |
| coral on coral-50 (error panel) | 4.5 : 1 |
| ink on sand (highlight pill) | 9.1 : 1 |
| white on ink (storefront primary button) | 16.1 : 1 |
| white on gold-700 (storefront primary hover) | 5.9 : 1 |
| gold-700 on white (accent text) | 5.9 : 1 |
| gold on white (accent lines, non-text) | 3.5 : 1 |
| ink on gold-50 (selected option, fee notice) | 14.3 : 1 |
| subtle on white | 6.8 : 1 |
| reef on lagoon-50 | 5.6 : 1 |
| field on white (control border) | 3.6 : 1 |
| success / warning on white | 5.1 / 5.1 : 1 |

Rules:

- Text on `lagoon` is always `ink`, never white. `lagoon` is 1.7 : 1 on white, so it is never text or a lone boundary on white.
- `coral` means "price is lower" or "something is wrong". Not for decoration. Coral text on `coral-50` sits at the 4.5 minimum, so it is never smaller than body size.
- One filled primary button per view area (`ink` in the storefront since 2026-12-22 and in staff since 2026-12-28). Everything else is outline or text.
- Storefront (2026-12-22): navy `ink` and antique gold replace teal. `gold` is never text; gold text uses `gold-700`. The staff screens followed on 2026-12-28 (section 15).
- Colour is never the only signal: sale = pill text, error = icon + text, stock = words, staff state = pill text or the timer label.
- No new colours, gradients or transparency effects without a change to this file.

## 4. Typography

- Family: **IBM Plex Sans Arabic** for all text in both scripts, with one exception since 2026-12-22 (owner): **Cormorant Garamond** 600 and 700 (Latin only, `@fontsource/cormorant-garamond` 5.3.1, OFL-1.1, `font-display: optional`) for the storefront wordmark, page titles and checkout section titles, as `font-serif` = `'Cormorant Garamond', 'IBM Plex Sans Arabic', serif`. Arabic letters have no Cormorant glyphs and fall back to IBM Plex Sans Arabic, so Arabic headings look as before. Body text, product names, prices, forms and the staff screens stay in IBM Plex Sans Arabic. Until 2026-12-21 there was no separate display face (owner, 2026-12-07). Bundled via `@fontsource/ibm-plex-sans-arabic`, self-hosted with `font-display: optional` and split by `unicode-range`. Fallback `system-ui, sans-serif`.
- Weights: 400 (text), 600 (labels, product titles, buttons), 700 (prices, headings). Page weight is checked with each change; fonts do not count toward the 200 KiB JS budget.
- Arabic needs more line height than Latin: use the values below for both, they suit Arabic.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 28 / 36 (mobile 22 / 30) | 700 | Banner headline, order confirmation heading |
| `h1` | 22 / 32 (mobile 20 / 28) | 700 | Page title on staff screens. Storefront page titles use 20 / 28 on mobile and `display` (28 / 36) from `md` (2026-12-22) |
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

## 5. Price in JOD and USD

- Format comes from `formatMoney()` (3 decimals for JOD, 2 for USD, Latin digits). Design only changes how it is shown.
- **Digits:** Western digits (`latn`) in both Arabic and English (owner, 2026-12-07). Numbers then match wallet transfer receipts.
- Card: amount in `price` (ink, 700) and the currency in `caption` size. Both orders come from `formatMoney()` (Arabic puts the currency after the amount, English `JOD 12.500`) (Intl order is kept, not reordered by hand).
- Fils digits (the 3 decimals) may be shown at `caption` size to keep the dinar part readable. Screen readers get the full value in one string.
- When a real previous price exists: current price in `coral`, previous price in `subtle` with a line through, plus a coral pill "-20%" (rounded down). Without a previous price, the price is plain `ink` and no pill.
- Price direction: wrap the amount in `<bdi>` or `dir="ltr"` on the number span so `12.500` never flips in RTL.

## 6. Spacing, radius, shadow, layout

- Base unit 4px. Scale: 4, 8, 12, 16, 24, 32, 48. Do not add other steps.
- Page max width 1280px; side gutter 16px mobile, 24px tablet, 32px desktop. Checkout and order pages use `max-w-2xl`, sign-in `max-w-md` (`max-w-lg` from `sm`, 2026-12-23).
- Grid gap: 8px mobile, 12px tablet, 16px desktop.
- Radius: `sm` 6px (inputs, pills), `md` 10px (staff buttons, tables, thumbnails), `lg` 16px (product photos, panels, banners, dialogs), `full` (storefront buttons, search field, category discs, icon buttons, quantity stepper). Storefront buttons became `full` on 2026-12-22 and staff buttons on 2026-12-28. Staff tables, panels and the order summary use `lg` since 2026-12-28.
- Shadows: almost none. Cards use a 1px `line` border. Only floating things (sticky cart bar, menus, toasts, dialogs) get `0 4px 16px rgb(10 36 48 / 0.12)`.
- Breakpoints (Tailwind default): base < 640, `sm` 640, `md` 768, `lg` 1024, `xl` 1280.
- Touch targets 44×44 minimum, in both bundles.

## 7. Components

### 7.1 Header (sticky)

- Full-width `surface` (white) band with a 1 px `line` bottom edge, `ink` text and icons (2026-12-22).
- Row 1 (mobile): menu button, wordmark, cart icon with count bubble. Row 2 (mobile): full-width search.
- Desktop (≥ 1024): one row: wordmark, search (grows to fill), language switch, sign in, cart.
- Wordmark: **Orcase shop** (owner, 2026-12-22), from `app.name`, in Latin letters in both languages with `lang="en"` and `dir="ltr"`. Set in `font-serif`: "Orcase" 28 / 32 (`wordmark` token) 700 `ink`; "shop" lowercase, 18 px 600 `gold-700`, on the same baseline. Below `sm` the wordmark is 22 px and "shop" 16 px, and the header actions use 8 px side padding, so wordmark, language, account and cart share one row at 360 px. No drawn logo yet.
- Cart count bubble: `ink` circle, white 12px number, sits on the cart icon's top-end corner.
- Language switch: text button showing the other language in its own script (the existing `nav.language` text), with `lang` set on it.
- The dev notice (`home.notice`) stays as a thin `muted` strip under the header.

### 7.2 Search

- `muted` field, height 44px (mobile) / 48px (desktop), radius `full`, 1 px `field` border (3.6 : 1, so the field stays visible on the white header), 2px `ink` outline on focus.
- Search icon at the inline start; clear (×) at the inline end when there is text.
- Placeholder in `subtle`: "Search products" and its Arabic translation in `messages.ts`. No brand examples in the placeholder.

### 7.3 Category nav row

- White band under the header, 1px `line` bottom border, horizontal scroll on mobile (no wrap), 14px 600 links.
- Active category: 3px `gold` bar under the text (inline, not a pill); `lagoon` until 2026-12-21.
- Scroll follows reading direction automatically in RTL; no arrow buttons and no visible scrollbar on mobile. From `lg` the links wrap onto a second line instead of scrolling (2026-12-22).

### 7.4 Promo banners

- Grid: mobile one banner full width (swipe carousel with scroll-snap, dots below); desktop 1 large + 2 stacked, radius `lg`.
- Background is a flat token colour (`lagoon-50`, `sand`, `reef` with white text) with one product photo or our own illustration. No stock "sale" art, no other brands' names.
- Headline `display`, one line of support text, one button ("Shop now", translated).
- Banner text must be live text, not inside images (translation and accessibility).
- Banners are only shown when the client provides real content. Until then they are hidden (owner, 2026-12-07).

### 7.5 Category tiles

- Built 2026-12-22 (owner choice): on the first page of all products only (no search, no category), between the catalogue head and the grid. Top-level categories, in the API order.
- Round disc 72 px (mobile) / 80 px (from `lg`), `gold-50` fill, 1 px `line` border that turns `gold` on hover. It shows the first clean picture of the newest listed product in the category or its children (`object-fit: cover`); without one, the first letter of the name in the serif face, `gold-700`, hidden from assistive technology.
- Label under the disc, `caption` 600 `ink`, max 2 lines, centred, 72 / 96 px wide.
- One row: horizontal scroll with a hidden scrollbar, spread across the width from `lg` when it fits. Loading: six `muted` placeholder discs.
- Offer pills on the disc are not built: there are no offers.

### 7.6 Product card

- No card border and no card padding (2026-12-22); the photo carries the shape. Whole card is one link to the product page (one focusable element plus the add button).
- Image area: square, radius `lg`, 1 px `line` border that turns `gold` on hover, `surface` background, no shadow, image `object-fit: contain` (section 9.1). Placeholder when no image: `muted` box with a picture outline in `line` (40 px, 48 px from `lg`), the same outline as the product page and cart (2026-12-23; categories have no icons).
- Name 12 px under the photo, `title-sm` 600 on mobile and `body` 600 from `sm` (2026-12-22).
- "From" in `caption` `subtle` and the price on one line, wrapping when narrow, directly under the name (4 px). The card is a column: the name takes its real height (no reserved second line), and the price row is pushed to the bottom with `mt-auto`, so prices still line up across a row when names differ in length (2026-12-22).
- Hover: the photo border turns `gold` and the photo scales to 103% over 150 ms; no scaling with `prefers-reduced-motion`.
- Unavailable: the `muted` / `subtle` pill of 7.8 under the price, with the photo at 50% opacity.
- Action under the price, outside the card link (2026-12-22): a full-width Secondary pill, 12 px above, `text-sm`. A product with one variant for sale gets "Add to cart" (`product.add`), which adds one and shows the cart notice under the button; a product with several variants gets "Options" (`product.options`), a link to its page. Both carry the product name as their accessible description. An unavailable product has no action. The notice line is reserved, so the grid does not move.
- Top-start corner: optional pill (`sand` "New", or `coral` "-20%").
- Name: `title-sm`, 2-line clamp.
- Price row (section 5).
- Status line in `caption`: "Unavailable" in `subtle` with the card image at 50% opacity; "Few left" in `warning` only from stock data.
- Add button: see the action line above; a quantity stepper on the card is not built.
- Catalogue head (2026-12-22): the page title with the product count under it, the sort control at the inline end (pill select with its own chevron, label in `caption` 600 `subtle`), then a `line` rule.
- Loading: eight `muted` placeholder cards (pulse only without reduced motion), hidden from assistive technology; the live "Loading" text stays.
- No results: one bordered panel (radius `lg`) with a search icon and the message.
- Pagination: Secondary buttons with direction chevrons that flip in RTL, the "Page n of m" text in `subtle`, above it a `line` rule; centred (2026-12-23).
- Grid: 2 columns mobile, 3 at `sm`, 4 at `lg` (2026-12-22; was up to 6 at `xl`). Larger photos suit a catalogue of 10 to 30 products. Row gap 8 px (12 px from `lg`; 2026-12-23, was 16 and 24 px), column gap as section 6. Each card already ends in the reserved 32 px notice line, so the visible space between rows is about 40 px (44 px from `lg`).

### 7.7 Buttons

| Variant | Look | Use |
|---|---|---|
| Primary | white 600 text, height 48 (44 min). `ink` fill, `gold-700` on hover, radius `full` (staff since 2026-12-28, height 44) | Add to cart (product page), Checkout, Send order, the main staff action |
| Secondary | white, 1px `ink` border and `ink` text, radius `full`, `muted` on hover (staff since 2026-12-28) | Continue shopping, Retry, Edit |
| Ghost | no border, `ink` text, `muted` on hover | Header actions, sign out |
| Danger text | `coral` text, no fill; on staff screens a 1 px `coral` border too (class `danger`), `muted` on hover (coral on `coral-50` measures 4.49 : 1 and fails axe) | Remove from cart, destructive staff actions such as Delete in the product list |

States: hover (`gold-700` fill on Primary, `muted` on the others), pressed scale 0.98, focus 2px outline with 2px offset in `ink` (staff `reef` until 2026-12-28), disabled 40% opacity with no hover and `cursor: not-allowed`, busy shows a spinner and keeps width. These states are the same in both bundles. The storefront Primary gates hover and press with `not-disabled:` (2026-12-23; was `enabled:`, which never matches a link, so Primary links such as the WhatsApp link had no hover colour).

### 7.8 Badges and pills

- Height 20px, padding 0 8px, radius `sm`, `pill` text.
- `coral` / white: discount. `sand` / `ink`: new or highlight. `lagoon-50` / `reef`: neutral info ("From supplier", if shown). `gold-50` / `gold-700`, radius `full`: staff status and timers (since 2026-12-28; `lagoon-50` / `reef` before). `muted` / `subtle`: unavailable.

### 7.9 Cart

- Mobile: list of rows (image 64px, name, unit price, stepper, line total, remove) inside one white panel with a 1 px `line` border and radius `lg`, then a sticky bottom bar with the total and the Checkout button (white bar, top shadow, safe-area padding).
- Desktop: list panel on the start side, summary panel on the end side (white, 1 px `line` border, radius `lg`, 24 px padding), sticky (2026-12-22; was a `muted` panel).
- Quantity stepper: pill shape, `field` border, − / number / +, each 44px target.
- Row (2026-12-22, layout fixed 2026-12-23): photo box 64 px (80 px from `sm`, radius `lg`, `line` border) on the start side; name in `body` 600 with a `field` underline, options and unit price in `caption` `subtle`, and the line total in `price` 700 at the inline end of the name line. Under them one row with the stepper at the start and Remove at the inline end (`coral` text with a bin icon, `muted` on hover); on mobile this row spans the full row width, under the photo too, so it never wraps; from `sm` it sits under the name. The list panel is white. The cart line carries no image yet, so the box stays the `muted` placeholder with a picture outline in `line` (as the product page).
- Summary shows subtotal and total only. The delivery fee line is not shown (release-one rule). On desktop the subtotal sits above a `line` rule in `price-lg`, then the Continue button.
- Empty cart: one bordered panel (radius `lg`) with a small cart icon, the message and a Secondary button "Continue shopping". No illustration.

### 7.10 Forms (sign in, OTP, checkout, staff forms)

- Label above field, 14px 600. Field 48px, 1px `field` border, radius `sm`, 16px text.
- Error: `coral` text under the field with an icon, field border `coral`, `aria-describedby` linked.
- OTP: 6 boxes or one field with `inputmode="numeric"` and `autocomplete="one-time-code"`; digits LTR even in Arabic.

### 7.11 Footer

- Built 2026-12-22 (owner chose the simple footer): `gold-50` band with a `gold` top line, the serif wordmark (not a link, so the header link stays the only one with the store name) and the existing `home.market` sentence in `subtle`, moved here from the catalogue head. No new text.
- The page is a column at least the screen tall, so the footer stays at the bottom of short pages.
- Not built yet: links (About, Contact, Policies), because their pages and copy need owner and legal review. No payment-method logos.

### 7.16 Page not found (2026-12-22)

- Centred in `max-w-md` (2026-12-23): a decorative 64 px `gold-50` circle with a `gold-700` compass, the title as section 4, the message in `subtle`, and the home link as a Primary button, the only action on the page. No "404" numeral: it would be new copy.

### 7.15 Order confirmation (2026-12-22)

- Title with a check mark in a `gold-50` circle (`gold-700` icon, decorative).
- Order card: `gold-50` panel with a `gold` border, radius `lg`; the reference in `h2` 700, left to right, and the products total in `price-lg`, side by side from `sm`; under a `gold` rule, the "order saved" sentence.
- Status lines (received, hold active, hold released) and the delivery note sit under the card, never on `gold-50`: `coral` on `gold-50` is 4.4 : 1, below the minimum. Since 2026-12-23 the status line is a box (radius `lg`, 16 px padding, 1 px border) with a decorative 20 px icon at the start: hold active is a `gold-700` clock on `muted` with a `line` border, received a `success` check on `muted`, hold released a `coral` warning sign with `coral` text and border on white.
- "Send on WhatsApp" in a bordered panel with an `h2` serif title, the message in a bordered `muted` box and a Primary button at least 240 px wide from `sm`, with a decorative speech-bubble icon before its text (2026-12-23; a generic bubble, not the WhatsApp logo).
- Signed out: one bordered card like sign in.

### 7.14 Sign in and phone verification (2026-12-22)

- From `sm`, one bordered card (radius `lg`, 32 px padding) inside `max-w-lg` (2026-12-23; was `max-w-md`, which left the phone number field 134 px wide next to the 240 px country list); below `sm` no card edge, so the form uses the full width and the list sits above the number. Title as section 4.
- Above the title (2026-12-23): a decorative 48 px `gold-50` circle with a `gold-700` line icon, a phone for sign in and a shield with a check for phone verification, like the check mark of 7.15.
- The verification code field shows its digits centred at `h2` size, 600, with wide letter spacing, left to right in both languages.
- Google and Apple stay disabled Secondary buttons under a `line` rule until social sign-in exists; no third-party logos.

### 7.13 Checkout (2026-12-22)

- `max-w-2xl`. Each step is a bordered panel (radius `lg`, 16 px padding, 24 px from `sm`) with its title in `h2` 700: delivery method, then the address for delivery.
- Pickup and Delivery are two equal pill choices, stacked full width on mobile with the radio and text at the start (the Arabic "office pickup" broke onto two lines inside a half-width pill), side by side and centred from `sm` (2026-12-23); selected: `gold-700` border, `gold-50` fill, `ink` 600 text. Radio dots in every choice use `accent-color: gold-700`, never the browser blue.
- Address (2026-12-23): two columns on every width, 12 px apart on mobile and 16 px from `sm`; Area and Delivery notes span both, the other six fields pair up in their order (Block and Street, Avenue and House, Floor and Apartment), so no field is left alone on a row.
- Delivery fee notice: its own region, `gold-50` panel with a `gold` border and a 4 px `gold` edge at the inline start, `ink` text. Its wording is legal copy and does not change with the design; it must stay at least this visible.
- Review and Confirm are Primary buttons, full width on mobile, at least 240 px from `sm`.
- Order summary in a panel: lines divided by `line`, the quantity after the name in `subtle` (2026-12-23), then the subtotal in `price-lg` under a 1 px `ink` rule, then the message preview in a bordered `muted` box.

### 7.12 Product page (2026-12-22)

- Two columns from `md`: gallery on the start side, details on the end side, 32 px apart (48 px from `lg`).
- Main photo: square, radius `lg`, 1 px `line` border. Without a photo the `muted` box shows a 64 px picture outline in `line`, hidden from assistive technology. Thumbnails 64 px on mobile in one row that scrolls sideways edge to edge, 80 px and wrapping from `sm`; radius `md`, 1 px `field` border, 2 px `gold-700` ring when selected.
- Above the title: a back link to the category, `gold-700` 600 text with a direction chevron that flips in RTL.
- Title as section 4, then description in `subtle` with 28 px lines (no gap when it is empty), then options under a 1 px `line` rule with 24 px space.
- Purchase panel (2026-12-23): one white panel, 1 px `line` border, radius `lg`, 16 px padding (24 px from `sm`, less at the bottom because the notice line is reserved). Price label and price on the start side, the stock pill at the inline end on the price line; then a `line` rule, the quantity and Add to cart, and the cart notice.
- Stock pill: `muted` fill, radius `full`, `caption` 600 with an 8 px dot in the same colour as the word; the word always stays.
- Quantity (2026-12-22): the cart stepper of 7.7 (`Stepper.tsx`, shared), starting at 1, from 1 to 10; visible label in `caption` 600 `subtle`, hidden from assistive technology because the group already reads "Quantity of <name>".
- The Add to cart button grows to fill the row next to the quantity control.
- "Back to products" is a quiet `gold-700` text link with a chevron, 24 px under the purchase panel, not a button.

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

1. Header colour: **Lagoon `#3FE0C5`, chosen 2026-12-01.** Replaced on 2026-12-22 by a white header (section 7.1); Lagoon stays an accent and the staff top bar colour.
2. Store name: **Orcase shop** (owner, 2026-12-22), shown as a text wordmark with "shop" smaller and lowercase. A drawn logo is still deferred.
3. Banner content: **the client supplies it; banners stay hidden until then** (2026-12-07). Product photos are closed (section 9.1).
4. Discounts: **none in release one** (2026-12-07). Pills, was-prices and sale styling ship hidden.

Open: the owner's review of the 2026-12-22 restyle (section 14), and whether the Arabic interface should also show an Arabic form of the store name.

## 12. Staff screens

The staff dashboard is a work tool for Finance, Sales, the warehouse and the owner. It uses the same tokens, type, spacing and states as the storefront, with these rules:

- **Top bar:** sticky `surface` bar with `ink` text and the title "Store staff" (`lagoon` until 2026-12-28). Tabs sit below it on `surface` with a `line` edge; tab text is `subtle`, `gold-700` on hover, and the selected tab is `ink` with a 3 px `gold` underline.
- **Cards and panels:** `surface` background, `line` border, radius `lg`, 16 px padding.
- **Tables:** inside the scroll region (`TableScroll`), so a wide table scrolls and the page does not. The region carries the `line` border and radius `lg`, and is `position: relative` so the hidden column labels (`sr`) stay inside it. Header row in `muted` with `subtle` `caption` text that does not wrap. Rows divided by `line`, `muted` on hover. Numbers aligned to the end with tabular figures; references, SKUs and other left-to-right codes do not wrap.
- **Status:** `gold-50` / `gold-700` pills with text, radius `full`. Errors use `coral-50` with a `coral` edge and `role="alert"`; a result notice (`output`) is white with a `line` border and a 4 px `gold` start edge.
- **Products list:** a toolbar with the search form (search field, status select, Search as Secondary) and "New product" as the filled Primary at the end. Name in 600, slug in `subtle` `caption`, Open and Delete on one line. Below 640 px each table row is a card: name and status pill on the first line, slug under it, the buttons under that; the column headers stay for screen readers only and the table keeps its row and cell roles.
- **Product editor and New product:** the same heading row with a back button. Each form is a panel; from 768 px the fields sit two per row (category and slug, the two names, the two descriptions), hints, the photo picker, "More details" and the save button span the row. The status line is its own panel with the buttons at the end. In an item panel the SKU is followed by `muted` mode and status pills, and each one-field form (price, mode, stock, attributes, photo) puts its save button next to the field as Secondary; Archive and Delete sit under a `line` divider. Only the product Save, Add item and New product are filled.
- **Order page (Finance and Sales):** a heading row with a back button (chevron, flipped in RTL) next to the order reference; from 1024 px two columns, the summary and items on the start side and the actions in a 416 px column on the end side; one column below.
- **Destructive actions** always go through the "Are you sure?" confirmation. Since 2026-12-28 it is a `gold-50` box with a `gold` border, radius `md`, the question on its own line in 600, "Yes, continue" as a filled `ink` button and "No" as Secondary.
- **Sales steps:** Prepared, Out to customer and Arrived sit in one panel as a numbered list (`ol`), each row a 32 px number disc and the step button, rows divided by `line`. The disc is `gold-50` / `gold-700` while the step can be done and `muted` / `subtle` when its button is disabled; the number is decorative (CSS counter with empty alternative text).
- **Not used in staff:** banners, offer pills, product grids or decoration.

## 13. Code changes from the 2026-12-07 decisions

Applied on branch `design/apply-tokens`, one commit each, with checks at 360 px and axe:

1. `--text-body` from 15 px (`0.9375rem`) to 16 px (`1rem`).
2. Product image areas (`CatalogPage`, `ProductPage`) from `bg-muted` to `bg-surface` when a photo exists; `muted` stays only for the no-image placeholder and the cart row placeholder.
3. Role aliases of the existing tokens: `--color-primary` = `reef`, `--color-accent` = `lagoon`, `--color-danger` = `coral`. New code uses the role names; the old names keep working.
4. The focus ring (2 px `primary` outline, 2 px offset) and the disabled button state (40% opacity, not-allowed cursor) are defined once in the base layer of `tokens.css`, shared by both bundles. Component utilities may still adjust the offset where an outline would be clipped.

## 14. Storefront restyle "Orcase shop" — 2026-12-22

Adopted by Claude, pending owner review, on branch `style/orcase-storefront`. Storefront only: no token value changed, so the staff screens look the same. No data, API, routing, state or validation change; the only text change is the store name.

Decisions:

1. Store name `app.name` = "Orcase shop" in both languages (owner), in Latin letters with `lang="en"` (Claude; an Arabic form can be added later).
2. White header with a `line` edge instead of the Lagoon band; `muted` search field with a `field` border, radius `full`.
3. Storefront buttons radius `full`; staff buttons unchanged.
4. Product cards without border or padding; rounded photo with a `line` border that turns `reef` on hover; grid up to 4 columns.
5. Storefront page titles 28 / 36 from `md` using the existing `display` token.
6. Product page layout of section 7.12; cart list and summary in white bordered panels.
7. Error panels and retry buttons use the shared Secondary button; the sort control gets a `field` border (it had a decorative `line` border under 3 : 1).

8. Navy and antique gold replace teal in the storefront (owner asked for a refined gold, 2026-12-22): new tokens `gold`, `gold-700`, `gold-50`; Primary in `ink` with a `gold-700` hover; storefront focus ring in `ink`. No existing token value changed, so the staff screens keep teal.
9. Checkout in panels with a more visible fee notice (section 7.13); the legal wording is unchanged.
10. Cormorant Garamond for the wordmark and headings in Latin script (section 4), chosen by the owner from three options after a short look at luxury store typography (serif headings with a sans body).
11. Simple footer (section 7.11), owner choice of 2026-12-22; the market sentence moved from the catalogue head into it.
12. Add to cart on catalogue cards (section 7.6), owner choice of 2026-12-22: added directly when the product has one variant for sale, otherwise an "Options" link to its page. The API card carries `singleVariantId` for this.
13. Product page quantity uses the cart stepper instead of a select (section 7.12), owner request of 2026-12-22.
14. Category tiles on the first catalogue page (section 7.5), owner choice of 2026-12-22: a picture from the category's newest listed product, else the first letter. The API category carries `coverSlug` and `coverImageId` for this.

Not done, because each needs logic or new copy: footer links (7.11), banners and any announcement strip.

## 15. Staff screens restyle — 2026-12-28

Adopted by Claude, pending owner review, on branch `style/staff-finance`. The owner asked for the staff screens in the storefront style, starting with the Finance screen. All the staff look lives in `apps/storefront/src/staff/staff.css`, so the colours changed on every staff tab at once; the layout change is in the order page shared by Finance and Sales. No token value, text, data, API, permission or state change.

Decisions:

1. Navy and gold replace teal in staff: white top bar, `ink` Primary with a `gold-700` hover, Secondary in `ink`, `gold` selected tab, `gold-50` / `gold-700` status pills, `ink` links and focus ring (section 12).
2. Staff buttons radius `full` like the storefront; tables, panels and the order summary radius `lg`.
3. Order page: back button with a chevron next to the reference, and two columns from 1024 px so Finance sees the order and the payment form side by side.
4. Fix: at 360 px the Finance list made the whole page 549 px wide. The hidden "Open" column label (`sr`, `position: absolute`) had no positioned ancestor, so the table scroll region did not clip it. The scroll region is now `position: relative`.
5. Pagers centred, as in the catalogue.

6. Section 3 and 7.6 now say what the code does: no component uses `lagoon`, `lagoon-50`, `reef` or `reef-700`; the card photo border turns `gold` on hover and the search field outline is `ink` (the text still said `reef`). The tokens stay in `tokens.css`; removing them is a separate cleanup.

7. Sales steps as one numbered list instead of one panel per button (branch `style/staff-sales`), so the order of the steps and the current one show at a glance.
8. The shared confirmation (`Ask`, 7 uses: Finance, Sales, refunds, late returns, product delete) as a `gold-50` box with a filled "Yes, continue".

9. Products list as cards below 640 px (branch `style/staff-products`), because names broke over three lines and the Open and Delete buttons were cut off at 360 px.
10. Product editor fields two per row from 768 px and save buttons next to their field, so one item no longer takes two screens on a desktop.
11. One back button component (`Back.tsx`) for the order page and the product screens; the heading row class is `page-head`.

12. Refunds, Reports and Audit (branch `style/staff-refunds-reports-audit`): every filter or request form is one `filters` grid (fields side by side, about 12 rem each, the button after the last field); the refunds status filter is at most 18 rem wide.
13. Money and quantity columns use `num`, and their headings line up with the figures in both directions; the report total row is bold on `muted`; report notes and the CSV line are smaller and `subtle`.
14. Below 640 px the refunds list is a card per refund (reference and status on the first line, amount and reason on the second, actions under them), and the audit and security event tables are a card per record with the column name before each value (`data-label`, read from the existing headings, hidden from screen readers because the table keeps its headers).
15. Audit values are wrapped in `bdi`, because in Arabic an LTR value such as the time showed as "10:28:02 2026-12-28"; report notes, which the API sends in English, are `dir="auto"`.

Not done: the audit log on a phone is as long as before (each record now reads as a labelled card instead of six narrow columns); the staff product list cannot show a thumbnail, because the list API returns no image (that would need an API change).

## Not used

- **Effects:** decorative gradients, glass or blur effects, gradient text.
- **Layout:** every section centred, and rows of three identical feature cards.
- **Colour:** a second primary colour, or colour without a text label for a state.
- **Themes:** dark mode in release one.
