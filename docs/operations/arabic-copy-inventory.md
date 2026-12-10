# Arabic copy inventory

Status: for owner review. Read-only inventory taken from `main` at `6c2a6eb` on 2026-12-10. No app text was changed.

This feeds the launch checklist item "Owner review of every Arabic text in the app and the staff screens" in `docs/operations/launch-checklist.md`.

Repository documentation is English-only, and `verify_docs.py --scan-arabic` rejects Arabic script in tracked Markdown. So this file holds only counts, keys and findings. The full list with the Arabic and English text of every key is kept outside Git, as a spreadsheet in the project's shared files (`arabic-review/arabic-texts.csv`), with empty `decision` and `requested change` columns for the owner.

## Scope and method

- Sources: every file under `apps/` with Arabic characters, excluding tests and dev seed data.
- Storefront texts: `apps/storefront/src/i18n/messages.ts`.
- WhatsApp message to Finance: `FINANCE_TEXT` in `apps/storefront/src/checkout/message.ts`.
- Staff texts: `apps/storefront/src/staff/i18n/*.ts`.
- Other: country names in `apps/storefront/src/phone.ts`, the OTP SMS in `apps/api/src/identity/otp-sender.ts`, the staff page title in `apps/storefront/staff.html`.
- Product names, descriptions and category names are data entered by staff, not app text.
- No English text is hard-coded in the screens: every visible label goes through the message files above.

## Totals

| Area | Texts |
|---|---|
| Storefront (customer screens) | 135 |
| WhatsApp message to Finance | 9 |
| Staff screens | 422 |
| Countries list, OTP SMS, staff page title | 17 |
| Total | 583 |

Automated checks on all 583 texts:

| Check | Result |
|---|---|
| Key missing in Arabic or English | 0 (the build enforces this for storefront and staff) |
| Arabic text identical to English | 0 |
| Placeholders such as `{count}` differ between languages | 0 |
| Eastern Arabic digits in Arabic text | 0 (matches the DESIGN.md decision for Western digits) |
| Arabic text with Latin words | 15, all intended brand or format names (Google, Apple, CSV, PNG, JPEG, SKU, UTC, Store) |

## Needs H or legal review (34 texts)

| Topic | Keys |
|---|---|
| Delivery fee | `checkout.feeTitle`, `fee` (WhatsApp message), `checkout.error.notice`. The "symbolic" fee text is shown on the checkout page and sent in the WhatsApp message. |
| Confirm order button | `checkout.confirm` |
| WhatsApp message to Finance | `greeting`, `reference`, `items`, `more`, `total`, `pickup`, `delivery`, `closing` |
| Privacy promise | `checkout.messageNote`, `checkout.messagePreview` |
| Reservation timing | `order.holdActive`, `order.holdReleased`, `order.saved` |
| Payment steps | `order.received`, `order.noContact`, `order.total`, `cart.subtotal`, `cart.nextStep` |
| Delivery and pickup | `checkout.pickupNote`, `checkout.deliveryNote`, `checkout.shipment`, `home.market` |
| Phone and sign-in | `signIn.intro`, `verify.intro` |
| Order limits | `checkout.error.limit` |
| Development notice | `home.notice` (must be replaced before launch) |
| Staff money terms | `status.LEGAL_REMEDY`, `late.intro`, `refunds.shortage`, `conflict.exceeds_credits` |

## Inconsistent wording

| # | Concept | Keys | Problem |
|---|---|---|---|
| W1 | Category vs item | `editor.category`, `catalog.categories`, `conflict.has_active_children`, `editor.items` | One Arabic word is used for both category and item (variant); categories also use a second word elsewhere. |
| W2 | Refund | `tab.refunds`, `refunds.*`, `status.REFUND*`, `conflict.exceeds_credits`, `late.*` | Four different Arabic words for refund; the most used one usually means returned goods. |
| W3 | Dialect | `conflict.no_active_item`, `conflict.no_price`, `conflict.sku_taken`, `conflict.slug_taken`, `actions.out`, `actions.delivered`, `conflict.reference_missing` | Colloquial words mixed into formal Arabic; two different words for customer. |
| W4 | Dropshipping | `status.DROPSHIPPING`, `stock.dropship`, `conflict.dropshipping_variant` | Two terms. |
| W5 | Deleted vs archived | `catalog.deleted`, `catalog.deleteDone`, `conflict.archived_product`, `status.ARCHIVED` | Same state shown as "deleted" and "archived". |
| W6 | SKU | `editor.sku`, `orders.sku`, `conflict.sku_taken`, `quick.hint` | Three terms. |
| W7 | Catalog tab | `tab.catalog`, `catalog.title` | Tab and screen title differ. |
| W8 | Delivery steps | `actions.out`, `actions.delivered`, `status.HANDED_OFF`, `status.DELIVERED` | Buttons and resulting statuses read differently; English "Arrived" vs "Delivered". |
| W9 | Sender phone hint | `actions.senderPhone` | Shows a Kuwait-only example, but any country code is accepted. |
| W10 | Customer says paid | `status.CUSTOMER_CLAIMED_TRANSFER` | Arabic and English tone differ. |
| W11 | Load error | `editor.error` | Arabic says product, English says item. |
| W12 | Totals | `common.total`, `cart.lineTotal`, `cart.subtotal`, `orders.lineTotal` | Several words for total. |

## Plural forms

Arabic needs different forms for 1, 2, 3 to 10, and 11 or more. These keys use one fixed form: `catalog.count` (storefront and staff), `orders.count`, `refunds.count`, `more` (WhatsApp message).

## Missing Arabic or missing text

| # | Where | What |
|---|---|---|
| M1 | Sales hand-off WhatsApp message, `apps/api/src/orders/sales-queue.service.ts` | English only, with English product names. |
| M2 | Finance new-order email, `apps/api/src/notify/finance-alert.service.ts` | English only. |
| M3 | Storefront page title, `apps/storefront/index.html` | English title on an Arabic page. |
| M4 | OTP SMS, `apps/api/src/identity/otp-sender.ts` | Store name is an English placeholder. |
| M5 | `app.name` | Placeholder until the client gives the store name. |
| M6 | Audit screen | Action names and security event types are shown as raw codes. |
| M7 | Status labels | A status without a label is shown as its raw code. |
| M8 | Terms, privacy, consent, site banner | Not written. Needs Kuwait legal review; banner content comes from the client. |
| M9 | `signIn.socialSoon` | Change when Google and Apple sign-in are set up. |
| M10 | `staff.skip`, `cart.lineTotal` | Unused keys. |
