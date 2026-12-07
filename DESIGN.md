# DESIGN.md: Store visual system

**Status: DRAFT, not approved.** The owner reviews this file before any visual styling is applied. Until then the design pause stays in force. Every value below comes from `apps/storefront/src/tokens.css` unless it is marked **Proposed**. Items marked **Owner decides** are left open.

This draft is not based on a survey of other sites. It writes down the direction already in the code and fixes the gaps found while reviewing it.

## Direction

The store sells to customers in Kuwait, in Arabic first and English second, on phones first. The staff dashboard is a work tool for Finance, Sales, the warehouse and the owner.

The direction already in the code is **calm and clear**: a deep teal for actions, a bright lagoon teal for highlights, warm sand and coral used sparingly, and generous white space. The storefront may use colour for warmth. The staff screens stay quiet and dense, with colour only for state.

## Colour

Light theme only in release one (**Owner decides**: dark mode later or never).

| Token | Value | Role | Contrast |
|---|---|---|---|
| `ink` | `#0a2430` | Body text, headings, icons | 16.1 on white |
| `subtle` | `#4e5d63` | Secondary text, hints, captions | 6.8 on white |
| `field` | `#7a8a90` | Input and control borders only, never text | 3.6 on white (non-text minimum 3) |
| `line` | `#dce3e4` | Dividers and table borders | Decorative |
| `muted` | `#f4f7f7` | Page background, table headers | |
| `surface` | `#ffffff` | Cards, panels, inputs | |
| `reef` | `#0a6e66` | **Primary**: buttons, links, focus ring, selected tab | 6.1 white text on it |
| `reef-700` | `#085751` | Primary hover and pressed | 8.4 white text on it |
| `lagoon` | `#3fe0c5` | **Accent**: staff top bar, highlights. Always with `ink` text | 9.7 ink on it; 1.7 on white, so never text or a lone boundary on white |
| `lagoon-50` | `#e3faf5` | Pills, selected rows, quiet emphasis | 5.6 reef text on it |
| `sand` | `#ffb547` | Promotional or attention badges, with `ink` text | 9.1 ink on it |
| `coral` | `#d7263d` | **Error**: messages, invalid borders, destructive actions | 5.0 on white |
| `coral-50` | `#fff1ec` | Error message background | 4.5 coral text on it (at the minimum, so no smaller than body size) |
| `success` | `#157f3b` | Success text and icons | 5.1 on white |
| `warning` | `#a85a00` | Warning text and timers near expiry | 5.1 on white |

Rules:

- **Primary colour:** one per screen region. `reef` is the only colour for primary actions.
- **Colour is never the only signal.** States also carry text: pills, `role="alert"` messages, and the timer label.
- **No new colours.** Gradients, transparency effects and new hues are not used without a change to this file.

## Typography

- **Family:** `IBM Plex Sans Arabic` for both scripts, falling back to `system-ui, sans-serif`. It is self-hosted with `font-display: optional` and split by `unicode-range`. One family keeps Arabic and Latin on the same rhythm. **Owner decides** if the brand needs a separate display face.
- **Weights:** 400 (body), 600 (titles, buttons), 700 (headings, prices).

| Token | Size / line height | Use |
|---|---|---|
| `display` | 28 / 36 px | Page hero, order confirmation heading |
| `h1` | 22 / 32 px | Page title |
| `h2` | 18 / 28 px | Section title, staff top bar title |
| `body` | **Proposed** 16 / 24 px (now 15 / 24) | Running text |
| `title-sm` | 14 / 21 px | Card titles, labels |
| `caption` | 13 / 20 px | Hints, table headers, timestamps |
| `pill` | 12 / 16 px | Status pills only |
| `price` | 18 / 24 px | Prices in lists |
| `price-lg` | 26 / 32 px | Price on the product page |

- **Proposed body size:** 15 px moves to 16 px. Arabic glyphs read small at 15 px on a phone, and inputs are already 16 px to stop iOS from zooming.
- **Line length:** 60 to 75 characters for running text, with `max-w-2xl` for reading content.

## Spacing

- **Scale:** Tailwind's 4 px scale. The steps in use are 1, 2, 3, 4, 6 and 8, that is 4, 8, 12, 16, 24 and 32 px. Do not add other steps.
- **Gaps:** 16 px between related blocks, and 24 to 32 px between sections.
- **Content width:** `max-w-7xl` for catalogue pages, `max-w-2xl` for checkout and order pages, and `max-w-md` for sign-in.
- **Touch targets:** at least 44 px high.

## Shape and depth

- **Radius:** `sm` 6 px (pills, small controls), `md` 10 px (buttons, inputs, cards, tables), `lg` 16 px (sheets and dialogs).
- **Shadow:** one shadow only, `float` (`0 4px 16px` ink at 12%), for floating elements such as the cart bar and dialogs. Cards use a `line` border, not a shadow.

## Components

- **Primary button:**
  - Rest: `reef` background with white text, weight 600, `md` radius, 44 px minimum height.
  - Hover: `reef-700`.
  - Focus: a 2 px `reef` outline with a 2 px offset.
  - Disabled: 40% opacity, no hover and a not-allowed cursor.
- **Secondary button:** `surface` background, `reef` text, `reef` 1 px border.
- **Quiet button** (`ghost`): no border, `reef` text. Use it for low-weight actions such as Sign out and Back.
- **Destructive action:** secondary style with `coral` text and border. It always goes through the "Are you sure?" confirmation.
- **Link:** `reef`, underlined in running text.
- **Input:**
  - Rest: `surface` background, `field` 1 px border, `md` radius, 16 px text.
  - Focus: `reef` border plus the focus ring.
  - Error: `coral` border plus the message text.
- **Card or panel:** `surface` background, `line` border, `md` radius and 16 px padding.
- **Table:**
  - Inside the scroll region (`TableScroll`), so a wide table scrolls and the page does not.
  - Header row: `muted` background with `caption` size.
  - Rows are divided by `line`.
  - Numbers are aligned to the end, with tabular figures.
- **Status pill:** `lagoon-50` background, `reef` text, `pill` size, `sm` radius.
- **Alert:** `coral-50` background with `coral` text for errors. Success uses plain `success` text.
- **Staff top bar:** a sticky `lagoon` bar with `ink` text. Tabs sit below it on `surface`, and the selected tab has a 2 px `reef` underline.

## Arabic and English, right to left and left to right

- Use logical properties only (`inline-start`, `margin-inline`, `inset-block-start`), never left or right.
- Icons that point a direction (back, next, chevrons) mirror in right-to-left. Icons that do not point (search, cart) never mirror.
- Order references, phone numbers, transfer references and SKUs are set `dir="ltr"` inside Arabic text.

## Numbers and money

- **Prices:** KWD with exactly 3 decimals through `formatKwd`, with Western digits (`latn`) in both languages.
- **Arabic digits:** **Owner decides** whether the Arabic interface switches to Arabic-Indic digits. The current choice keeps numbers identical to transfer receipts.
- **Tabular figures** in tables, prices and timers.

## Imagery and icons

- **Icons:** inline SVG, 24 px, 1.5 px stroke, `currentColor`, with no icon font and no emoji as icons. **Proposed:** keep the current hand-made icons. Adopt one open-source set (for example Lucide, ISC licence) only if more than about ten icons are needed.
- **Product photos:** square, on a `surface` background, with no drop shadow. The same crop is used in lists and on the product page. The owner supplies them.
- **Logo and brand name:** **Owner decides.** None exists in the code. The staff bar uses the text "Store staff".

## Accessibility

- WCAG 2.2 AA, checked by axe in the browser tests on every staff and storefront screen.
- Body text contrast is at least 4.5:1. Controls and boundaries are at least 3:1.
- Focus is always visible. Motion is limited to short transitions, and none when `prefers-reduced-motion` is set.

## Not used

- **Effects:** gradients for decoration, glass or blur effects, gradient text.
- **Layout:** every section centred, and rows of three identical feature cards.
- **Colour:** a second primary colour, or colour without a text label for a state.

## Changes from the current code if this draft is approved

1. **Body text:** `--text-body` from 15 px to 16 px. Check every screen at 360 px afterwards.
2. **Roles in names:** add role names as aliases of the existing tokens (`--color-primary` = `reef`, `--color-accent` = `lagoon`, `--color-danger` = `coral`). New code uses the role names, and the old names stay working.
3. **Shared states:** write down the focus ring and the disabled state once in shared CSS, so the storefront and staff screens match.

## Decisions for the owner

1. Approve the teal direction (`reef`, `lagoon`, `sand`, `coral`), or provide brand colours.
2. Logo and brand name.
3. A display font for headings, or IBM Plex Sans Arabic only.
4. Body text at 16 px.
5. Western digits in Arabic, or Arabic-Indic digits.
6. Dark mode: not in release one, later, or never.
7. Product photo style and who supplies the photos.
