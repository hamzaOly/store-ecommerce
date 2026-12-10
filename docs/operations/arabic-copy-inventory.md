# Arabic copy inventory

Status: for owner review. Read-only inventory taken from `main` at `6c2a6eb` on 2026-12-10. No app text was changed.

This feeds the launch checklist item "Owner review of every Arabic text in the app and the staff screens" in `docs/operations/launch-checklist.md`.

## How to use this document

1. Read the "Needs H or legal review" list first. These texts make promises to customers about money, delivery, reservations or privacy.
2. Read the "Inconsistent wording" list and pick one Arabic term for each concept.
3. Read the "Missing Arabic" list. These texts reach people in English only, or do not exist yet.
4. Scan the full table at the end. Write the wanted Arabic next to any row you want changed, by its number or key.

Changes are made later in a separate pull request, after the owner decides.

## Scope and method

- Sources: every file under `apps/` with Arabic characters, excluding tests and dev seed data.
- Storefront texts: `apps/storefront/src/i18n/messages.ts`.
- WhatsApp message to Finance: `FINANCE_TEXT` in `apps/storefront/src/checkout/message.ts`.
- Staff texts: `apps/storefront/src/staff/i18n/*.ts`.
- Other Arabic: country names in `apps/storefront/src/phone.ts`, the OTP SMS in `apps/api/src/identity/otp-sender.ts`, and the staff page title in `apps/storefront/staff.html`.
- Product names, descriptions and category names are not app text. Staff enter them as data, so they are not in this inventory.
- No English text is hard-coded in the screens: every visible label goes through the message files above.

## Totals

| Area | Texts |
|---|---|
| Storefront (customer screens) | 135 |
| WhatsApp message to Finance | 9 |
| Staff screens | 422 |
| Countries list, OTP SMS, staff page title | 17 |
| Total | 583 |

Every key has both an Arabic and an English text. The code enforces this at build time for the storefront and the staff screens.

Flags used in the table:

| Flag | Meaning | Rows in full table |
|---|---|---|
| H/legal | Customer promise about money, delivery, reservation, privacy or a legal term. Needs owner review, and Kuwait legal review before real money. | 34 |
| Wording | Same idea written in different words, or a word used for two ideas. | 50 |
| Plural | Number shown with one fixed Arabic form, wrong for some counts. | 5 |
| Before launch | Placeholder or development text that must change before launch. | 3 |
| Unused | Key exists but no screen shows it. | 2 |

## Needs H or legal review

Customer-facing, by topic. Row numbers point to the full table.

| Topic | Keys | Why |
|---|---|---|
| Delivery fee | `checkout.feeTitle`, `fee` (WhatsApp message), `checkout.error.notice` | States a "symbolic" fee set and collected by the delivery company, outside the transfer amount. The fee is an accepted open risk that needs Kuwait legal review. The fee text is shown on the checkout page and sent in the WhatsApp message. |
| Confirm order button | `checkout.confirm` | The click that creates the order and reserves stock. Owner keeps this label. |
| WhatsApp message to Finance | `greeting`, `reference`, `items`, `more`, `total`, `pickup`, `delivery`, `closing` | Text the customer sends in their own name. Owner keeps this text. |
| Privacy promise | `checkout.messageNote`, `checkout.messagePreview` | Says the message does not include the name or address. |
| Reservation timing | `order.holdActive`, `order.holdReleased`, `order.saved` | Promises how long stock is reserved and what happens when it ends. |
| Payment steps | `order.received`, `order.noContact`, `order.total`, `cart.subtotal`, `cart.nextStep` | Describe what Finance does and that totals cover products only. |
| Delivery and pickup | `checkout.pickupNote`, `checkout.deliveryNote`, `checkout.shipment`, `home.market` | Promises about who contacts the customer, shipping in one delivery, and Kuwait-only service. |
| Phone and sign-in | `signIn.intro`, `verify.intro` | Reason the phone number is collected. No consent text exists yet. |
| Order limits | `checkout.error.limit` | Tells customers they cannot place more orders. |
| Development notice | `home.notice` | Says no order or payment can be completed. Must be replaced before launch. |
| Staff money terms | `status.LEGAL_REMEDY`, `late.intro`, `refunds.shortage`, `conflict.exceeds_credits` | Staff-only, but use legal and refund terms that should match the final refund policy. |

## Inconsistent wording

| # | Concept | What the screens say today | Suggestion for the owner to decide |
|---|---|---|---|
| W1 | Category vs item | "الصنف" means Category in `editor.category`, but means Item (variant) in `editor.items`, `editor.sku`, `needs.item` and many more. The storefront calls categories "الأصناف" (`catalog.categories`), while staff errors call them "التصنيف" (`conflict.has_active_children`). | One word for category (for example "التصنيف" or "الفئة") and keep "الصنف" for item only. |
| W2 | Refund | "المرتجعات" / "مرتجع" (tabs, refunds screen, statuses), "الاسترداد" (`refunds.requestForm`, `status.REFUNDED`), "الاسترجاع" (`conflict.exceeds_credits`, `conflict.own_request`), "الإرجاع" (`late.*`). "مرتجعات" usually means returned goods, not money back. | One word for money back, for example "الاسترداد". |
| W3 | Dialect | Mostly formal Arabic, with some colloquial words: "ما في" (`conflict.no_active_item`, `conflict.no_price`), "ثاني" (`conflict.sku_taken`, `conflict.slug_taken`), "طلع للزبون" (`actions.out`), "وصل" (`actions.delivered`), "اخترْه" (`conflict.reference_missing`). Customer is "الزبون" in some texts and "العميل" in others. | Pick formal or Jordanian/Kuwaiti tone for staff, and one word for customer. |
| W4 | Dropshipping | "شحن من المورد" (`status.DROPSHIPPING`) vs "الشحن المباشر" (`stock.dropship`, `conflict.dropshipping_variant`). | One term. |
| W5 | Deleted vs archived | A removed product shows as "محذوف" (`catalog.deleted`, `catalog.deleteDone`, `conflict.archived_product`), but the same status elsewhere shows as "مؤرشف" (`status.ARCHIVED`). | Decide if staff see "deleted" or "archived" for the same thing. |
| W6 | SKU and codes | "رمز الصنف" (`editor.sku`, `orders.sku`), "رقم الـ SKU" (`conflict.sku_taken`), "رمز المنتج" (`quick.hint`). Slug is "المعرّف". | One term for SKU. |
| W7 | Catalog tab | Tab "الكتالوج" (`tab.catalog`), screen title "المنتجات" (`catalog.title`). | Same word for tab and title. |
| W8 | Delivery steps | Button "طلع للزبون" (`actions.out`) leads to status "سُلِّم للتوصيل" (`status.HANDED_OFF`); button "وصل" (`actions.delivered`, English "Arrived") leads to "تم التوصيل" (`status.DELIVERED`). Pickup orders also see "للتوصيل". | Button and resulting status should read the same. |
| W9 | Sender phone hint | `actions.senderPhone` shows "+965…", but customer phones may use any country code since PR #9. | Remove the Kuwait-only example. |
| W10 | Customer says paid | `status.CUSTOMER_CLAIMED_TRANSFER`: Arabic "العميل أبلغ بالتحويل", English "Customer says paid". | Fine in meaning; align tone. |
| W11 | Product vs item load error | `editor.error`: Arabic "المنتج", English "the item". | Align. |
| W12 | Totals | "الإجمالي" (`common.total`), "المجموع" (`cart.lineTotal`), "مجموع المنتجات" (`cart.subtotal`, `order.total`), "إجمالي السطر" (`orders.lineTotal`). | One word per meaning. |

## Plural forms

Arabic needs different forms for 1, 2, 3 to 10, and 11 or more. These texts use one fixed form, so some counts read wrong (for example "3 منتج").

| Key | Arabic today |
|---|---|
| `catalog.count` (storefront and staff) | {count} منتج |
| `orders.count` | {count} طلب |
| `refunds.count` | {count} مرتجع |
| `more` (WhatsApp message, wrong for 1, 2 and 11 or more) | و{count} منتجات أخرى |

## Missing Arabic or missing text

| # | Where | What |
|---|---|---|
| M1 | Sales hand-off WhatsApp message, built in `apps/api/src/orders/sales-queue.service.ts` | English only, and uses the English product names. Sales staff read it. |
| M2 | Finance new-order email, `apps/api/src/notify/finance-alert.service.ts` | Subject and body are English only. |
| M3 | Storefront page title, `apps/storefront/index.html` | `<title>Store</title>` is English on an Arabic page. |
| M4 | OTP SMS, `apps/api/src/identity/otp-sender.ts` | Arabic is "Store: رمز التحقق {code}". The store name is English and a placeholder. |
| M5 | Store name `app.name` | "المتجر" / "Store" is a placeholder until the client gives the name. |
| M6 | Audit screen | Action names and security event types are shown as raw English codes. |
| M7 | Status labels | Any status without a label is shown as its raw English code. |
| M8 | Terms, privacy, consent, site banner | No text exists in the app. Written after Kuwait legal review. Banner content comes from the client. |
| M9 | Social sign-in | `signIn.socialSoon` says Google and Apple are not available yet. Change when they are set up. |
| M10 | Unused keys | `staff.skip` and `cart.lineTotal` have text but no screen shows them. |

## Other Arabic texts

| # | File | Screen | Arabic | English | Flags |
|---|---|---|---|---|---|
| O1 | apps/storefront/staff.html | Staff browser tab title | لوحة الموظفين | (none) | |
| O2 | apps/api/src/identity/otp-sender.ts | OTP SMS | Store: رمز التحقق {code} | Store: your code is {code} | Before launch |
| O3 | apps/storefront/src/phone.ts | Sign in, country code list | الكويت | Kuwait (+965) | |
| O4 | apps/storefront/src/phone.ts | Sign in, country code list | السعودية | Saudi Arabia (+966) | |
| O5 | apps/storefront/src/phone.ts | Sign in, country code list | الإمارات | United Arab Emirates (+971) | |
| O6 | apps/storefront/src/phone.ts | Sign in, country code list | البحرين | Bahrain (+973) | |
| O7 | apps/storefront/src/phone.ts | Sign in, country code list | قطر | Qatar (+974) | |
| O8 | apps/storefront/src/phone.ts | Sign in, country code list | عُمان | Oman (+968) | |
| O9 | apps/storefront/src/phone.ts | Sign in, country code list | الأردن | Jordan (+962) | |
| O10 | apps/storefront/src/phone.ts | Sign in, country code list | مصر | Egypt (+20) | |
| O11 | apps/storefront/src/phone.ts | Sign in, country code list | سوريا | Syria (+963) | |
| O12 | apps/storefront/src/phone.ts | Sign in, country code list | لبنان | Lebanon (+961) | |
| O13 | apps/storefront/src/phone.ts | Sign in, country code list | العراق | Iraq (+964) | |
| O14 | apps/storefront/src/phone.ts | Sign in, country code list | فلسطين | Palestine (+970) | |
| O15 | apps/storefront/src/phone.ts | Sign in, country code list | تركيا | Turkey (+90) | |
| O16 | apps/storefront/src/phone.ts | Sign in, country code list | بريطانيا | United Kingdom (+44) | |
| O17 | apps/storefront/src/phone.ts | Sign in, country code list | أمريكا وكندا | United States and Canada (+1) | |

## Full table

Placeholders in braces, such as {count}, are filled in by the app and must stay as they are.

### Storefront (customer screens) (135 texts)

| # | Key | File | Screen | Arabic | English | Flags |
|---|---|---|---|---|---|---|
| 1 | `app.name` | i18n/messages.ts | Header, all pages | المتجر | Store | Before launch |
| 2 | `app.skip` | i18n/messages.ts | Header, all pages | انتقل إلى المحتوى | Skip to content |  |
| 3 | `nav.language` | i18n/messages.ts | Header, all pages | English | العربية |  |
| 4 | `home.notice` | i18n/messages.ts | Home | هذه نسخة تجريبية للتطوير. لا يمكن إتمام أي طلب أو دفع بعد. | This is a development preview. No order or payment can be completed yet. | H/legal, Before launch |
| 5 | `home.market` | i18n/messages.ts | Home | التوصيل والاستلام داخل الكويت فقط، والأسعار بالدينار الكويتي. | Delivery and pickup within Kuwait only, with prices in Kuwaiti dinars. | H/legal |
| 6 | `catalog.all` | i18n/messages.ts | Catalog list | كل المنتجات | All products |  |
| 7 | `catalog.categories` | i18n/messages.ts | Catalog list | الأصناف | Categories | Wording |
| 8 | `catalog.allIn` | i18n/messages.ts | Catalog list | كل {name} | All {name} | Wording |
| 9 | `catalog.searchLabel` | i18n/messages.ts | Catalog list | ابحث عن منتج | Search for a product |  |
| 10 | `catalog.searchButton` | i18n/messages.ts | Catalog list | بحث | Search |  |
| 11 | `catalog.searchClear` | i18n/messages.ts | Catalog list | امسح البحث | Clear search |  |
| 12 | `catalog.searchResults` | i18n/messages.ts | Catalog list | نتائج البحث عن «{q}» | Results for “{q}” |  |
| 13 | `catalog.sortLabel` | i18n/messages.ts | Catalog list | الترتيب | Sort by |  |
| 14 | `catalog.sort.newest` | i18n/messages.ts | Catalog list | الأحدث | Newest |  |
| 15 | `catalog.sort.price_asc` | i18n/messages.ts | Catalog list | السعر: من الأقل | Price: low to high |  |
| 16 | `catalog.sort.price_desc` | i18n/messages.ts | Catalog list | السعر: من الأعلى | Price: high to low |  |
| 17 | `catalog.count` | i18n/messages.ts | Catalog list | {count} منتج | {count} products | Plural |
| 18 | `catalog.empty` | i18n/messages.ts | Catalog list | لا توجد منتجات مطابقة. | No matching products. |  |
| 19 | `catalog.loading` | i18n/messages.ts | Catalog list | جارٍ التحميل… | Loading… |  |
| 20 | `catalog.error` | i18n/messages.ts | Catalog list | تعذّر تحميل المنتجات. | The products could not be loaded. |  |
| 21 | `catalog.retry` | i18n/messages.ts | Catalog list | أعد المحاولة | Try again |  |
| 22 | `store.loadFailed` | i18n/messages.ts | All pages | تعذّر تحميل سلتك أو حسابك. | Your cart or account could not be loaded. |  |
| 23 | `catalog.fromLabel` | i18n/messages.ts | Catalog list | ابتداءً من | From |  |
| 24 | `catalog.unavailable` | i18n/messages.ts | Catalog list | غير متوفر | Unavailable |  |
| 25 | `catalog.available` | i18n/messages.ts | Catalog list | متوفر | Available |  |
| 26 | `catalog.pages` | i18n/messages.ts | Catalog list | الصفحات | Pages |  |
| 27 | `catalog.previous` | i18n/messages.ts | Catalog list | السابق | Previous |  |
| 28 | `catalog.next` | i18n/messages.ts | Catalog list | التالي | Next |  |
| 29 | `catalog.pageOf` | i18n/messages.ts | Catalog list | صفحة {page} من {pages} | Page {page} of {pages} |  |
| 30 | `product.back` | i18n/messages.ts | Product page | العودة إلى المنتجات | Back to products |  |
| 31 | `product.imageOf` | i18n/messages.ts | Product page | صورة {n} من {total} | Image {n} of {total} |  |
| 32 | `product.options` | i18n/messages.ts | Product page | الخيارات | Options |  |
| 33 | `product.price` | i18n/messages.ts | Product page | السعر | Price |  |
| 34 | `product.loadError` | i18n/messages.ts | Product page | تعذّر تحميل المنتج. | The product could not be loaded. |  |
| 35 | `notFound.title` | i18n/messages.ts | Page not found | الصفحة غير موجودة | Page not found |  |
| 36 | `notFound.body` | i18n/messages.ts | Page not found | لم نجد ما تبحث عنه. | We could not find what you were looking for. |  |
| 37 | `notFound.home` | i18n/messages.ts | Page not found | العودة إلى الصفحة الرئيسية | Back to the home page |  |
| 38 | `cart.title` | i18n/messages.ts | Cart | سلة التسوق | Shopping cart |  |
| 39 | `cart.link` | i18n/messages.ts | Cart | السلة ({count}) | Cart ({count}) |  |
| 40 | `cart.empty` | i18n/messages.ts | Cart | سلتك فارغة. | Your cart is empty. |  |
| 41 | `cart.quantity` | i18n/messages.ts | Cart | الكمية | Quantity |  |
| 42 | `cart.quantityOf` | i18n/messages.ts | Cart | كمية {name} | Quantity of {name} |  |
| 43 | `cart.remove` | i18n/messages.ts | Cart | إزالة | Remove |  |
| 44 | `cart.increase` | i18n/messages.ts | Cart | زيادة كمية {name} | Increase quantity of {name} |  |
| 45 | `cart.decrease` | i18n/messages.ts | Cart | تقليل كمية {name} | Decrease quantity of {name} |  |
| 46 | `cart.keepShopping` | i18n/messages.ts | Cart | متابعة التسوق | Continue shopping |  |
| 47 | `cart.removeOf` | i18n/messages.ts | Cart | إزالة {name} | Remove {name} |  |
| 48 | `cart.unitPrice` | i18n/messages.ts | Cart | سعر الوحدة | Unit price |  |
| 49 | `cart.lineTotal` | i18n/messages.ts | Cart | المجموع | Total | Unused, Wording |
| 50 | `cart.notForSale` | i18n/messages.ts | Cart | لم يعد متاحاً للبيع | No longer for sale |  |
| 51 | `cart.subtotal` | i18n/messages.ts | Cart | مجموع المنتجات | Products subtotal | H/legal |
| 52 | `cart.nextStep` | i18n/messages.ts | Cart | تفاصيل الاستلام أو التوصيل في الخطوة التالية. | Pickup or delivery details come in the next step. | H/legal |
| 53 | `cart.continue` | i18n/messages.ts | Cart | متابعة | Continue |  |
| 54 | `cart.added` | i18n/messages.ts | Cart | أُضيفت إلى السلة. | Added to the cart. |  |
| 55 | `cart.updated` | i18n/messages.ts | Cart | تم تحديث السلة. | The cart was updated. |  |
| 56 | `cart.error.unavailable` | i18n/messages.ts | Cart | هذا المنتج غير متاح للبيع الآن. | This item is not for sale right now. |  |
| 57 | `cart.error.quantity_unavailable` | i18n/messages.ts | Cart | الكمية المطلوبة غير متوفرة. | The requested quantity is not available. |  |
| 58 | `cart.error.cart_full` | i18n/messages.ts | Cart | وصلت السلة إلى الحد الأقصى من المنتجات. | The cart has reached its item limit. |  |
| 59 | `cart.error.generic` | i18n/messages.ts | Cart | تعذّر تحديث السلة. | The cart could not be updated. |  |
| 60 | `product.add` | i18n/messages.ts | Product page | أضف إلى السلة | Add to cart |  |
| 61 | `account.signIn` | i18n/messages.ts | Header | تسجيل الدخول | Sign in |  |
| 62 | `account.signOut` | i18n/messages.ts | Header | تسجيل الخروج | Sign out |  |
| 63 | `signIn.title` | i18n/messages.ts | Sign in | تسجيل الدخول | Sign in |  |
| 64 | `signIn.intro` | i18n/messages.ts | Sign in | سجّل الدخول برقم هاتفك لإكمال الطلب. | Sign in with your phone number to complete your order. | H/legal |
| 65 | `signIn.phone` | i18n/messages.ts | Sign in | رقم الهاتف | Phone number |  |
| 66 | `signIn.phoneHint` | i18n/messages.ts | Sign in | اكتب الرقم بدون مفتاح الدولة، أو الصق الرقم كاملاً. | Enter the number without the country code, or paste the full number. |  |
| 67 | `signIn.phoneHintOther` | i18n/messages.ts | Sign in | اكتب الرقم كاملاً يبدأ بـ + ثم مفتاح الدولة. | Enter the full number starting with + and the country code. |  |
| 68 | `signIn.country` | i18n/messages.ts | Sign in | مفتاح الدولة | Country code |  |
| 69 | `signIn.countryOther` | i18n/messages.ts | Sign in | دولة أخرى | Other country |  |
| 70 | `signIn.send` | i18n/messages.ts | Sign in | أرسل الرمز | Send code |  |
| 71 | `signIn.code` | i18n/messages.ts | Sign in | رمز التحقق | Verification code |  |
| 72 | `signIn.codeHint` | i18n/messages.ts | Sign in | أدخل الرمز المكوّن من 6 أرقام المرسل إلى {phone}. | Enter the 6-digit code sent to {phone}. |  |
| 73 | `signIn.verify` | i18n/messages.ts | Sign in | تحقّق | Verify |  |
| 74 | `signIn.change` | i18n/messages.ts | Sign in | تغيير الرقم | Change number |  |
| 75 | `signIn.google` | i18n/messages.ts | Sign in | المتابعة مع Google | Continue with Google |  |
| 76 | `signIn.apple` | i18n/messages.ts | Sign in | المتابعة مع Apple | Continue with Apple |  |
| 77 | `signIn.socialSoon` | i18n/messages.ts | Sign in | الدخول عبر Google وApple غير متاح بعد. | Google and Apple sign-in are not available yet. | Before launch |
| 78 | `signIn.error.phone` | i18n/messages.ts | Sign in | أدخل رقم هاتف صحيحاً مع مفتاح الدولة. | Enter a valid phone number with its country code. |  |
| 79 | `signIn.error.phoneKuwait` | i18n/messages.ts | Sign in | رقم الكويت يتكون من 8 أرقام ويبدأ بـ 4 أو 5 أو 6 أو 9. | A Kuwait number has 8 digits and starts with 4, 5, 6 or 9. |  |
| 80 | `signIn.error.code` | i18n/messages.ts | Sign in | أدخل رمزاً من 6 أرقام. | Enter a 6-digit code. |  |
| 81 | `signIn.error.try_later` | i18n/messages.ts | Sign in | طلبات كثيرة. حاول مرة أخرى لاحقاً. | Too many requests. Please try again later. |  |
| 82 | `signIn.error.invalid_code` | i18n/messages.ts | Sign in | الرمز غير صحيح أو منتهي. | The code is wrong or has expired. |  |
| 83 | `signIn.error.sign_in_refused` | i18n/messages.ts | Sign in | لا يمكن تسجيل الدخول بهذا الحساب. | This account cannot sign in. |  |
| 84 | `signIn.error.generic` | i18n/messages.ts | Sign in | حدث خطأ. حاول مرة أخرى. | Something went wrong. Please try again. |  |
| 85 | `verify.title` | i18n/messages.ts | Phone verification | توثيق رقم الهاتف | Verify your phone number |  |
| 86 | `verify.intro` | i18n/messages.ts | Phone verification | يجب توثيق رقم هاتفك قبل تأكيد الطلب. | Your phone number must be verified before you confirm an order. | H/legal |
| 87 | `checkout.title` | i18n/messages.ts | Checkout | إتمام الطلب | Checkout |  |
| 88 | `checkout.needSignIn` | i18n/messages.ts | Checkout | سجّل الدخول وتحقق من رقم هاتفك للمتابعة. | Sign in and verify your phone number to continue. |  |
| 89 | `checkout.method` | i18n/messages.ts | Checkout | طريقة الاستلام | Pickup or delivery |  |
| 90 | `checkout.pickup` | i18n/messages.ts | Checkout | استلام من المكتب | Office pickup |  |
| 91 | `checkout.pickupNote` | i18n/messages.ts | Checkout | يتواصل معك فريق المبيعات لتحديد مكان الاستلام وموعده عندما يجهز طلبك. | The sales team will contact you about the pickup place and time when your order is ready. | H/legal |
| 92 | `checkout.delivery` | i18n/messages.ts | Checkout | توصيل | Delivery |  |
| 93 | `checkout.deliveryNote` | i18n/messages.ts | Checkout | بعد تأكيد الطلب سيطلب منك فريق المالية مشاركة موقعك على الخريطة عبر واتساب. | After you confirm, the finance team will ask you to share your map location on WhatsApp. | H/legal |
| 94 | `checkout.shipment` | i18n/messages.ts | Checkout | يُرسل طلبك في شحنة واحدة عندما تجهز كل المنتجات. | Your order ships in one delivery once every item is ready. | H/legal |
| 95 | `checkout.address` | i18n/messages.ts | Checkout | عنوان التوصيل | Delivery address |  |
| 96 | `checkout.field.area` | i18n/messages.ts | Checkout | المنطقة | Area |  |
| 97 | `checkout.field.block` | i18n/messages.ts | Checkout | القطعة | Block |  |
| 98 | `checkout.field.street` | i18n/messages.ts | Checkout | الشارع | Street |  |
| 99 | `checkout.field.avenue` | i18n/messages.ts | Checkout | الجادة (اختياري) | Avenue (optional) |  |
| 100 | `checkout.field.building` | i18n/messages.ts | Checkout | المنزل أو المبنى | House or building |  |
| 101 | `checkout.field.floor` | i18n/messages.ts | Checkout | الطابق (اختياري) | Floor (optional) |  |
| 102 | `checkout.field.apartment` | i18n/messages.ts | Checkout | الشقة (اختياري) | Apartment (optional) |  |
| 103 | `checkout.field.notes` | i18n/messages.ts | Checkout | ملاحظات للتوصيل (اختياري) | Delivery notes (optional) |  |
| 104 | `checkout.required` | i18n/messages.ts | Checkout | هذا الحقل مطلوب. | This field is required. |  |
| 105 | `checkout.tooLong` | i18n/messages.ts | Checkout | النص أطول من المسموح. | This text is too long. |  |
| 106 | `checkout.review` | i18n/messages.ts | Checkout | مراجعة الطلب | Review order |  |
| 107 | `checkout.summary` | i18n/messages.ts | Checkout | ملخص الطلب | Order summary |  |
| 108 | `checkout.messagePreview` | i18n/messages.ts | Checkout | رسالة واتساب التي ستُرسلها إلى فريق المالية | The WhatsApp message you will send to the finance team | H/legal |
| 109 | `checkout.messageNote` | i18n/messages.ts | Checkout | تفتح الرسالة جاهزة في واتساب وترسلها أنت بنفسك. لا تتضمن اسمك أو عنوانك. | The message opens ready in WhatsApp and you send it yourself. It does not include your name or address. | H/legal |
| 110 | `checkout.referencePending` | i18n/messages.ts | Checkout | يُضاف عند التأكيد | added on confirmation |  |
| 111 | `checkout.confirm` | i18n/messages.ts | Checkout | تأكيد الطلب | Confirm order | H/legal |
| 112 | `checkout.feeTitle` | i18n/messages.ts | Checkout | رسوم التوصيل | Delivery fee | H/legal |
| 113 | `checkout.confirming` | i18n/messages.ts | Checkout | جارٍ تأكيد الطلب… | Confirming your order… |  |
| 114 | `checkout.error.stock` | i18n/messages.ts | Checkout | بعض المنتجات لم تعد متاحة بالكمية الموجودة في سلتك. راجع السلة ثم حاول مرة أخرى. | Some items are no longer available in the quantity in your cart. Review your cart and try again. |  |
| 115 | `checkout.error.limit` | i18n/messages.ts | Checkout | لديك طلبات مفتوحة كثيرة. أكمل طلباتك الحالية أو انتظر قبل طلب جديد. | You have too many open orders. Finish your current orders or wait before placing a new one. | H/legal |
| 116 | `checkout.error.unavailable` | i18n/messages.ts | Checkout | تأكيد الطلبات غير متاح الآن. حاول لاحقاً. | Order confirmation is not available right now. Please try later. |  |
| 117 | `checkout.error.notice` | i18n/messages.ts | Checkout | تغيّر إشعار رسوم التوصيل. أعد تحميل الصفحة وراجع طلبك من جديد. | The delivery fee notice has changed. Reload the page and review your order again. | H/legal |
| 118 | `checkout.error.signIn` | i18n/messages.ts | Checkout | انتهت جلستك. سجّل الدخول من جديد ثم أكمل الطلب. | Your session has ended. Sign in again, then finish your order. |  |
| 119 | `checkout.error.phone` | i18n/messages.ts | Checkout | تحقق من رقم هاتفك قبل تأكيد الطلب. | Verify your phone number before you confirm an order. |  |
| 120 | `checkout.error.generic` | i18n/messages.ts | Checkout | تعذّر تأكيد الطلب. يمكنك المحاولة مرة أخرى دون تكرار الطلب. | We could not confirm your order. You can try again without creating a duplicate. |  |
| 121 | `order.title` | i18n/messages.ts | Order saved page | تم حفظ طلبك | Your order is saved |  |
| 122 | `order.reference` | i18n/messages.ts | Order saved page | رقم الطلب | Order reference |  |
| 123 | `order.total` | i18n/messages.ts | Order saved page | مجموع المنتجات | Products total | H/legal |
| 124 | `order.saved` | i18n/messages.ts | Order saved page | طلبك محفوظ ويراه فريق المالية حتى لو لم ترسل رسالة واتساب. | Your order is saved and the finance team can see it even if you do not send the WhatsApp message. | H/legal |
| 125 | `order.holdActive` | i18n/messages.ts | Order saved page | المنتجات محجوزة لك حتى {time}. أرسل رسالة واتساب قبل ذلك ليستمر الحجز. | Your items are reserved until {time}. Send the WhatsApp message before then to keep the reservation. | H/legal |
| 126 | `order.holdReleased` | i18n/messages.ts | Order saved page | انتهى حجز المنتجات لأن فريق المالية لم يستلم رسالتك في الوقت المحدد. تواصل مع فريق المالية عبر واتساب لمعرفة المتاح. | The reservation ended because the finance team did not receive your message in time. Contact the finance team on WhatsApp to see what is still available. | H/legal |
| 127 | `order.received` | i18n/messages.ts | Order saved page | استلم فريق المالية رسالتك وسيرسل لك تعليمات الدفع. | The finance team received your message and will send you the payment instructions. | H/legal |
| 128 | `order.sendTitle` | i18n/messages.ts | Order saved page | أرسل الرسالة إلى فريق المالية | Send the message to the finance team |  |
| 129 | `order.messageTitle` | i18n/messages.ts | Order saved page | نص الرسالة الجاهزة | The ready message |  |
| 130 | `order.send` | i18n/messages.ts | Order saved page | فتح واتساب وإرسال الرسالة | Open WhatsApp and send the message |  |
| 131 | `order.retry` | i18n/messages.ts | Order saved page | لم يفتح واتساب؟ افتحه مرة أخرى | WhatsApp did not open? Open it again |  |
| 132 | `order.noContact` | i18n/messages.ts | Order saved page | رقم فريق المالية غير متاح الآن. طلبك محفوظ وسيتواصل معك فريق المالية. | The finance team number is not available right now. Your order is saved and the finance team will contact you. | H/legal |
| 133 | `order.loadError` | i18n/messages.ts | Order saved page | تعذّر تحميل الطلب. | The order could not be loaded. |  |
| 134 | `order.needSignIn` | i18n/messages.ts | Order saved page | سجّل الدخول لعرض طلبك. | Sign in to see your order. |  |
| 135 | `order.continue` | i18n/messages.ts | Order saved page | متابعة التسوق | Continue shopping |  |

### WhatsApp message to Finance (customer sends it) (9 texts)

| # | Key | File | Screen | Arabic | English | Flags |
|---|---|---|---|---|---|---|
| 136 | `greeting` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | مرحباً، أود إتمام طلبي. | Hello, I would like to complete my order. | H/legal |
| 137 | `reference` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | رقم الطلب: {ref} | Order reference: {ref} | H/legal |
| 138 | `items` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | المنتجات: | Items: | H/legal |
| 139 | `more` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | و{count} منتجات أخرى | and {count} more | H/legal, Plural |
| 140 | `total` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | مجموع المنتجات: {total} | Products total: {total} | H/legal |
| 141 | `pickup` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | طريقة الاستلام: استلام من المكتب | Fulfilment: office pickup | H/legal |
| 142 | `delivery` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | طريقة الاستلام: توصيل | Fulfilment: delivery | H/legal |
| 143 | `fee` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | يُضاف رسم توصيل رمزي تحدده شركة التوصيل وتحصّله منك عند الاستلام، وهو غير مشمول في مبلغ التحويل. | A symbolic delivery fee, set by the delivery company, is collected by them on receipt. It is not included in the transfer amount. | H/legal |
| 144 | `closing` | checkout/message.ts (FINANCE_TEXT) | Checkout preview, Order saved page, WhatsApp | أرجو تزويدي بتعليمات الدفع. | Please send me the payment instructions. | H/legal |

### Staff screens (422 texts)

| # | Key | File | Screen | Arabic | English | Flags |
|---|---|---|---|---|---|---|
| 145 | `actions.title` | staff/i18n/actions.ts | Order detail actions | الإجراءات | Actions |  |
| 146 | `actions.sure` | staff/i18n/actions.ts | Order detail actions | هل أنت متأكد؟ {action} | Are you sure? {action} |  |
| 147 | `actions.yes` | staff/i18n/actions.ts | Order detail actions | نعم، تابع | Yes, continue |  |
| 148 | `actions.no` | staff/i18n/actions.ts | Order detail actions | إلغاء | Cancel |  |
| 149 | `actions.timeLeft` | staff/i18n/actions.ts | Order detail actions | الوقت المتبقي | Time left |  |
| 150 | `actions.holdLeft` | staff/i18n/actions.ts | Order detail actions | حجز المخزون: {time} | Stock hold: {time} |  |
| 151 | `actions.settleLeft` | staff/i18n/actions.ts | Order detail actions | مهلة التسوية: {time} | Settlement window: {time} |  |
| 152 | `actions.expired` | staff/i18n/actions.ts | Order detail actions | انتهى الوقت | Time is up |  |
| 153 | `actions.noDeadline` | staff/i18n/actions.ts | Order detail actions | لا يوجد عدّاد | No timer |  |
| 154 | `actions.message` | staff/i18n/actions.ts | Order detail actions | وصلت رسالة الواتساب | WhatsApp message received |  |
| 155 | `actions.senderPhone` | staff/i18n/actions.ts | Order detail actions | رقم المرسل (+965…) | Sender phone (+965…) | Wording |
| 156 | `actions.messageMatched` | staff/i18n/actions.ts | Order detail actions | تم تسجيل الرسالة. حجز المخزون لن ينتهي الآن. | Message recorded. The stock hold no longer expires. |  |
| 157 | `actions.messageNotMatched` | staff/i18n/actions.ts | Order detail actions | رقم المرسل لا يطابق الطلب. سُجّل كاستثناء في التواصل. | The sender number does not match the order. Recorded as a contact exception. |  |
| 158 | `actions.verify` | staff/i18n/actions.ts | Order detail actions | تأكيد الدفعة | Confirm payment |  |
| 159 | `actions.settle` | staff/i18n/actions.ts | Order detail actions | تسجيل دفعة التسوية | Record settlement payment |  |
| 160 | `actions.wallet` | staff/i18n/actions.ts | Order detail actions | المحفظة | Wallet |  |
| 161 | `actions.chooseWallet` | staff/i18n/actions.ts | Order detail actions | اختر محفظة | Choose a wallet |  |
| 162 | `actions.amount` | staff/i18n/actions.ts | Order detail actions | المبلغ الواصل (د.ك) | Amount received (KWD) |  |
| 163 | `actions.transfer` | staff/i18n/actions.ts | Order detail actions | مرجع التحويل | Transfer reference |  |
| 164 | `actions.creditedAt` | staff/i18n/actions.ts | Order detail actions | وقت وصول المبلغ | Credited at |  |
| 165 | `actions.evidence` | staff/i18n/actions.ts | Order detail actions | صورة الإثبات | Evidence image |  |
| 166 | `actions.amountInvalid` | staff/i18n/actions.ts | Order detail actions | أدخل مبلغاً مثل 1.250. | Enter an amount such as 1.250. |  |
| 167 | `actions.evidenceMissing` | staff/i18n/actions.ts | Order detail actions | اختر صورة الإثبات. | Choose the evidence image. |  |
| 168 | `actions.dateInvalid` | staff/i18n/actions.ts | Order detail actions | أدخل وقت وصول المبلغ. | Enter the time the money was credited. |  |
| 169 | `actions.verified` | staff/i18n/actions.ts | Order detail actions | تم تسجيل الدفعة. الحالة: {status} | Payment recorded. Status: {status} |  |
| 170 | `actions.alreadyRecorded` | staff/i18n/actions.ts | Order detail actions | سجّل موظف آخر هذا التحويل من قبل. لم يتغير شيء. | This transfer was already recorded by another user. Nothing changed. |  |
| 171 | `actions.reject` | staff/i18n/actions.ts | Order detail actions | رفض وإلغاء حجز المخزون | Reject and release the stock hold |  |
| 172 | `actions.rejectWait` | staff/i18n/actions.ts | Order detail actions | يمكن الرفض عند انتهاء مهلة التسوية. | Rejecting is possible when the settlement window ends. |  |
| 173 | `actions.cancelled` | staff/i18n/actions.ts | Order detail actions | أُلغي الطلب وتحرّر حجز المخزون. | Order cancelled and stock hold released. |  |
| 174 | `actions.handoff` | staff/i18n/actions.ts | Order detail actions | تسليم للمبيعات | Hand to Sales |  |
| 175 | `actions.openSales` | staff/i18n/actions.ts | Order detail actions | افتح واتساب المبيعات | Open WhatsApp to Sales |  |
| 176 | `actions.salesNoNumber` | staff/i18n/actions.ts | Order detail actions | لا يوجد رقم للمبيعات. انسخ الرسالة التالية وأرسلها بنفسك. | No Sales number is set. Copy the message below and send it yourself. |  |
| 177 | `actions.handedOff` | staff/i18n/actions.ts | Order detail actions | تم تسجيل التسليم للمبيعات. | Hand-off to Sales recorded. |  |
| 178 | `actions.notAllowed` | staff/i18n/actions.ts | Order detail actions | غير متاح في حالة الطلب الحالية. | Not available in the current order state. |  |
| 179 | `actions.prepared` | staff/i18n/actions.ts | Order detail actions | تم التجهيز | Prepared |  |
| 180 | `actions.out` | staff/i18n/actions.ts | Order detail actions | طلع للزبون | Out to customer | Wording |
| 181 | `actions.delivered` | staff/i18n/actions.ts | Order detail actions | وصل | Arrived | Wording |
| 182 | `actions.stepDone` | staff/i18n/actions.ts | Order detail actions | تم التسجيل. حالة التجهيز: {status} | Recorded. Fulfilment: {status} |  |
| 183 | `actions.latePayment` | staff/i18n/actions.ts | Order detail actions | تسجيل دفعة متأخرة لإرجاعها | Record a late payment to return | Wording |
| 184 | `late.title` | staff/i18n/actions.ts | Late payments to return | دفعات متأخرة يجب إرجاعها | Late payments to return | Wording |
| 185 | `late.intro` | staff/i18n/actions.ts | Late payments to return | وصلت هذه الدفعات بعد استرداد الطلب بالكامل. يبقى الطلب مغلقاً. أرجع كل دفعة للزبون. | These payments arrived after the order was fully refunded. The order stays closed. Return each payment to the customer. | H/legal |
| 186 | `late.order` | staff/i18n/actions.ts | Late payments to return | الطلب | Order |  |
| 187 | `late.request` | staff/i18n/actions.ts | Late payments to return | طلب الإرجاع | Request the return | Wording |
| 188 | `late.requested` | staff/i18n/actions.ts | Late payments to return | طُلب الإرجاع | Return requested | Wording |
| 189 | `late.done` | staff/i18n/actions.ts | Late payments to return | أُنشئ طلب الإرجاع. اعتمده وأرسله من شاشة الاسترداد. | Return request created. Approve and send it from Refunds. | Wording |
| 190 | `late.empty` | staff/i18n/actions.ts | Late payments to return | لا توجد دفعات متأخرة لإرجاعها. | No late payments to return. |  |
| 191 | `conflict.already_confirmed` | staff/i18n/actions.ts | Order detail actions | سجّل موظف آخر هذه الرسالة من قبل. أُعيد تحميل الطلب. | Another user already recorded this message. The order was reloaded. |  |
| 192 | `conflict.order_closed` | staff/i18n/actions.ts | Order detail actions | الطلب مغلق. لم يتغير شيء. | The order is closed. Nothing changed. |  |
| 193 | `conflict.paid_order` | staff/i18n/actions.ts | Order detail actions | الطلب مدفوع من قبل. لم يتغير شيء. | The order is already paid. Nothing changed. |  |
| 194 | `conflict.has_credits` | staff/i18n/actions.ts | Order detail actions | على الطلب دفعة من قبل. استخدم إجراءات التسوية. | The order already has a payment. Use the settlement actions. |  |
| 195 | `conflict.not_underpaid` | staff/i18n/actions.ts | Order detail actions | الطلب لم يعد فيه نقص في الدفع. | The order is no longer underpaid. |  |
| 196 | `conflict.window_open` | staff/i18n/actions.ts | Order detail actions | مهلة التسوية لم تنتهِ بعد. | The settlement window has not ended yet. |  |
| 197 | `conflict.not_paid` | staff/i18n/actions.ts | Order detail actions | الطلب لم يُدفع بعد. | The order is not paid yet. |  |
| 198 | `conflict.reference_reused` | staff/i18n/actions.ts | Order detail actions | مرجع التحويل مستخدم من قبل بتفاصيل مختلفة. | This transfer reference was already used with different details. |  |
| 199 | `conflict.wrong_step` | staff/i18n/actions.ts | Order detail actions | سجّل موظف آخر هذه الخطوة، أو الطلب في خطوة مختلفة. أُعيد تحميل الطلب. | Another user already recorded this step, or the order is at a different step. The order was reloaded. |  |
| 200 | `conflict.not_ready` | staff/i18n/actions.ts | Order detail actions | ليست كل المواد جاهزة. يجب استلام مواد المورّد أولاً. | Not all items are ready. Supplier items must be received first. |  |
| 201 | `audit.error` | staff/i18n/audit.ts | Audit | تعذّر تحميل السجلات. | Could not load the records. |  |
| 202 | `audit.forbidden` | staff/i18n/audit.ts | Audit | ليست لديك صلاحية لعرض سجلات التدقيق. | You do not have permission to see the audit records. |  |
| 203 | `audit.badFilter` | staff/i18n/audit.ts | Audit | تحقق من المرشحات ثم حاول مجدداً. | Check the filters and try again. |  |
| 204 | `audit.prevAudit` | staff/i18n/audit.ts | Audit | صفحة التدقيق السابقة | Previous audit page |  |
| 205 | `audit.nextAudit` | staff/i18n/audit.ts | Audit | صفحة التدقيق التالية | Next audit page |  |
| 206 | `audit.prevEvent` | staff/i18n/audit.ts | Audit | صفحة الأحداث السابقة | Previous event page |  |
| 207 | `audit.nextEvent` | staff/i18n/audit.ts | Audit | صفحة الأحداث التالية | Next event page |  |
| 208 | `audit.showing` | staff/i18n/audit.ts | Audit | عرض {from} إلى {to} | Showing {from} to {to} |  |
| 209 | `audit.filters` | staff/i18n/audit.ts | Audit | مرشحات التدقيق | Audit filters |  |
| 210 | `audit.from` | staff/i18n/audit.ts | Audit | من | From |  |
| 211 | `audit.to` | staff/i18n/audit.ts | Audit | إلى | To |  |
| 212 | `audit.action` | staff/i18n/audit.ts | Audit | الإجراء | Action |  |
| 213 | `audit.entityType` | staff/i18n/audit.ts | Audit | نوع الكيان | Entity type |  |
| 214 | `audit.entityId` | staff/i18n/audit.ts | Audit | معرّف الكيان | Entity id |  |
| 215 | `audit.actorId` | staff/i18n/audit.ts | Audit | معرّف المنفّذ | Actor id |  |
| 216 | `audit.result` | staff/i18n/audit.ts | Audit | النتيجة | Result |  |
| 217 | `audit.any` | staff/i18n/audit.ts | Audit | أي | Any |  |
| 218 | `audit.filter` | staff/i18n/audit.ts | Audit | تصفية | Filter |  |
| 219 | `audit.csv` | staff/i18n/audit.ts | Audit | تنزيل التدقيق (CSV) | Download audit (CSV) |  |
| 220 | `audit.csvHint` | staff/i18n/audit.ts | Audit | حدّد «من» و«إلى» ثم اضغط تصفية لتنزيل التدقيق بصيغة CSV. | Set From and To, then Filter, to download the audit as CSV. |  |
| 221 | `audit.financeOnly` | staff/i18n/audit.ts | Audit | ترى أحداث الدفع والاسترداد فقط. | You see payment and refund events only. |  |
| 222 | `audit.noRecords` | staff/i18n/audit.ts | Audit | لا توجد سجلات تدقيق مطابقة. | No audit records match. |  |
| 223 | `audit.time` | staff/i18n/audit.ts | Audit | الوقت (UTC) | Time (UTC) |  |
| 224 | `audit.actor` | staff/i18n/audit.ts | Audit | المنفّذ | Actor |  |
| 225 | `audit.entity` | staff/i18n/audit.ts | Audit | الكيان | Entity |  |
| 226 | `audit.details` | staff/i18n/audit.ts | Audit | التفاصيل | Details |  |
| 227 | `audit.eventFilters` | staff/i18n/audit.ts | Audit | مرشحات أحداث الأمان | Security event filters |  |
| 228 | `audit.eventType` | staff/i18n/audit.ts | Audit | نوع الحدث | Event type |  |
| 229 | `audit.severity` | staff/i18n/audit.ts | Audit | الخطورة | Severity |  |
| 230 | `audit.filterEvents` | staff/i18n/audit.ts | Audit | تصفية الأحداث | Filter events |  |
| 231 | `audit.noEvents` | staff/i18n/audit.ts | Audit | لا توجد أحداث أمان مطابقة. | No security events match. |  |
| 232 | `audit.event` | staff/i18n/audit.ts | Audit | الحدث | Event |  |
| 233 | `audit.user` | staff/i18n/audit.ts | Audit | المستخدم | User |  |
| 234 | `audit.network` | staff/i18n/audit.ts | Audit | الشبكة | Network |  |
| 235 | `audit.recorded` | staff/i18n/audit.ts | Audit | مسجّلة | recorded |  |
| 236 | `audit.none` | staff/i18n/audit.ts | Audit | لا شيء | none |  |
| 237 | `audit.title` | staff/i18n/audit.ts | Audit | سجل التدقيق | Audit |  |
| 238 | `audit.log` | staff/i18n/audit.ts | Audit | سجل التدقيق | Audit log |  |
| 239 | `audit.events` | staff/i18n/audit.ts | Audit | أحداث الأمان | Security events |  |
| 240 | `catalog.title` | staff/i18n/catalog.ts | Catalog, product editor | المنتجات | Products |  |
| 241 | `catalog.search` | staff/i18n/catalog.ts | Catalog, product editor | بحث | Search |  |
| 242 | `catalog.new` | staff/i18n/catalog.ts | Catalog, product editor | منتج جديد | New product |  |
| 243 | `catalog.error` | staff/i18n/catalog.ts | Catalog, product editor | تعذّر تحميل المنتجات. | Could not load products. |  |
| 244 | `catalog.name` | staff/i18n/catalog.ts | Catalog, product editor | الاسم | Name |  |
| 245 | `catalog.slug` | staff/i18n/catalog.ts | Catalog, product editor | المعرّف | Slug |  |
| 246 | `catalog.open` | staff/i18n/catalog.ts | Catalog, product editor | فتح {name} | Open {name} |  |
| 247 | `catalog.empty` | staff/i18n/catalog.ts | Catalog, product editor | لا توجد منتجات. استخدم «منتج جديد» لإضافة أول منتج. | No products. Use New product to add the first one. |  |
| 248 | `catalog.count` | staff/i18n/catalog.ts | Catalog, product editor | {count} منتج | {count} products | Plural |
| 249 | `catalog.delete` | staff/i18n/catalog.ts | Catalog, product editor | حذف | Delete |  |
| 250 | `catalog.deleteName` | staff/i18n/catalog.ts | Catalog, product editor | حذف {name} | Delete {name} |  |
| 251 | `catalog.deleteAction` | staff/i18n/catalog.ts | Catalog, product editor | حذف «{name}» من المتجر | Delete "{name}" from the store |  |
| 252 | `catalog.deleteDone` | staff/i18n/catalog.ts | Catalog, product editor | تم حذف «{name}». اختر «محذوف» في فلتر الحالة لاسترجاعه. | "{name}" was deleted. Choose Deleted in the status filter to restore it. | Wording |
| 253 | `catalog.deleted` | staff/i18n/catalog.ts | Catalog, product editor | محذوف | Deleted | Wording |
| 254 | `conflict.has_open_order` | staff/i18n/catalog.ts | Catalog, product editor | هذا المنتج ضمن طلب مفتوح، لذلك لا يمكن حذفه. | This product is in an open order, so it cannot be deleted. |  |
| 255 | `conflict.has_open_reservation` | staff/i18n/catalog.ts | Catalog, product editor | لهذا المنتج حجز مخزون، لذلك لا يمكن حذفه. | This product has a stock reservation, so it cannot be deleted. |  |
| 256 | `conflict.no_location` | staff/i18n/catalog.ts | Catalog, product editor | لا يوجد موقع مخزون فعّال. أضف موقعاً من المستودعات أولاً. | There is no active stock location. Add one under Warehouses first. |  |
| 257 | `conflict.no_location_grant` | staff/i18n/catalog.ts | Catalog, product editor | ليس لديك صلاحية على موقع المخزون هذا. اطلب منحك صلاحية الموقع أولاً. | You have no access to this stock location. Ask for a location grant first. |  |
| 258 | `editor.price` | staff/i18n/catalog.ts | Catalog, product editor | السعر (د.ك) | Price (KWD) |  |
| 259 | `editor.quantityInvalid` | staff/i18n/catalog.ts | Catalog, product editor | الكمية يجب أن تكون عدداً صحيحاً. | Quantity must be a whole number. |  |
| 260 | `quick.hint` | staff/i18n/catalog.ts | Catalog, product editor | املأ هذه الخانات واضغط حفظ. يظهر المنتج في المتجر فوراً، ورمز المنتج ورابطه يُنشآن تلقائياً. | Fill these and press Save. The product goes into the store at once; its code and link are made for you. | Wording |
| 261 | `quick.quantity` | staff/i18n/catalog.ts | Catalog, product editor | الكمية المتوفرة | Quantity in stock |  |
| 262 | `quick.more` | staff/i18n/catalog.ts | Catalog, product editor | تفاصيل إضافية (اختياري) | More details (optional) |  |
| 263 | `quick.saving` | staff/i18n/catalog.ts | Catalog, product editor | جارٍ الحفظ… | Saving… |  |
| 264 | `quick.saved` | staff/i18n/catalog.ts | Catalog, product editor | تم الحفظ كمسودة. اضغط «انشر» لعرض المنتج في المتجر. | Saved as a draft. Press Publish to put the product in the store. |  |
| 265 | `quick.photoFailed` | staff/i18n/catalog.ts | Catalog, product editor | تم حفظ المنتج وهو في المتجر، لكن الصورة لم تُرفع. {reason} أضف الصورة من قسم الصور في الأسفل. | The product is saved and in the store, but the photo did not upload. {reason} Add the photo under Photos below. |  |
| 266 | `needs.title` | staff/i18n/catalog.ts | Catalog, product editor | غير مكتمل: هذا المنتج ليس في المتجر بعد | Not finished: this product is not in the store yet |  |
| 267 | `needs.draftTitle` | staff/i18n/catalog.ts | Catalog, product editor | مسودة: هذا المنتج ليس في المتجر بعد | Draft: this product is not in the store yet |  |
| 268 | `needs.ready` | staff/i18n/catalog.ts | Catalog, product editor | جاهز. اضغط «انشر» لعرض المنتج في المتجر. | Ready. Press Publish to put the product in the store. |  |
| 269 | `needs.item` | staff/i18n/catalog.ts | Catalog, product editor | أضف صنفاً من الأسفل. | Add an item below. |  |
| 270 | `needs.archived` | staff/i18n/catalog.ts | Catalog, product editor | كل أصناف هذا المنتج مؤرشفة. استعد صنفاً من الأسفل. | All items of this product are archived. Restore an item below. |  |
| 271 | `editor.restoredItems` | staff/i18n/catalog.ts | Catalog, product editor | تمت استعادة المنتج، لكن أصنافه ما زالت مؤرشفة. استعد صنفاً من الأسفل ليظهر المنتج في المتجر. | The product is restored, but its items are still archived. Restore an item below so the product shows in the store. |  |
| 272 | `needs.price` | staff/i18n/catalog.ts | Catalog, product editor | الصنف {sku} بلا سعر. حدّد سعره من الصنف. | Item {sku} has no price. Set its price on the item. |  |
| 273 | `needs.stock` | staff/i18n/catalog.ts | Catalog, product editor | الصنف {sku} بلا مخزون، لذلك يعرضه المتجر غير متوفر. أضف كمية من الصنف. | Item {sku} has no stock, so the store shows it as unavailable. Add a quantity on the item. |  |
| 274 | `needs.image` | staff/i18n/catalog.ts | Catalog, product editor | المنتج بلا صورة. أضف واحدة من قسم الصور. | The product has no photo. Add one under Photos. |  |
| 275 | `stock.dropship` | staff/i18n/catalog.ts | Catalog, product editor | هذا الصنف بنمط الشحن المباشر، فلا يحتفظ بمخزون ويُباع فقط بوجود عرض مورّد. للبيع من المخزون غيّر نمطه من الأعلى. | This item is dropshipping, so it holds no stock and sells only with a supplier offer. To sell from stock, change its mode above. | Wording |
| 276 | `variant.modeForm` | staff/i18n/catalog.ts | Catalog, product editor | نمط {sku} | Mode for {sku} |  |
| 277 | `variant.saveMode` | staff/i18n/catalog.ts | Catalog, product editor | حفظ النمط | Save mode |  |
| 278 | `variant.modeSaved` | staff/i18n/catalog.ts | Catalog, product editor | تم حفظ النمط. | Mode saved. |  |
| 279 | `image.choose` | staff/i18n/catalog.ts | Catalog, product editor | الصورة (PNG أو JPEG حتى 5 ميغابايت) | Photo (PNG or JPEG, up to 5 MB) |  |
| 280 | `image.type` | staff/i18n/catalog.ts | Catalog, product editor | اختر ملف PNG أو JPEG. | Choose a PNG or JPEG file. |  |
| 281 | `image.size` | staff/i18n/catalog.ts | Catalog, product editor | حجم الملف أكبر من 5 ميغابايت. | The file is larger than 5 MB. |  |
| 282 | `image.none` | staff/i18n/catalog.ts | Catalog, product editor | لم تُختر صورة | No photo chosen |  |
| 283 | `image.preview` | staff/i18n/catalog.ts | Catalog, product editor | معاينة الصورة | Photo preview |  |
| 284 | `image.title` | staff/i18n/catalog.ts | Catalog, product editor | الصور | Photos |  |
| 285 | `image.empty` | staff/i18n/catalog.ts | Catalog, product editor | لا توجد صور بعد. | No photos yet. |  |
| 286 | `image.line` | staff/i18n/catalog.ts | Catalog, product editor | الصورة {number}: {status} | Photo {number}: {status} |  |
| 287 | `image.status.PENDING` | staff/i18n/catalog.ts | Catalog, product editor | قيد الفحص | Being checked |  |
| 288 | `image.status.CLEAN` | staff/i18n/catalog.ts | Catalog, product editor | جاهزة | Ready |  |
| 289 | `image.status.REJECTED` | staff/i18n/catalog.ts | Catalog, product editor | مرفوضة | Rejected |  |
| 290 | `image.form` | staff/i18n/catalog.ts | Catalog, product editor | رفع صورة | Upload a photo |  |
| 291 | `image.forItem` | staff/i18n/catalog.ts | Catalog, product editor | تظهر مع | Show for |  |
| 292 | `image.allItems` | staff/i18n/catalog.ts | Catalog, product editor | كل الأصناف | All items |  |
| 293 | `image.item` | staff/i18n/catalog.ts | Catalog, product editor | الصنف {sku} | Item {sku} |  |
| 294 | `image.upload` | staff/i18n/catalog.ts | Catalog, product editor | رفع الصورة | Upload photo |  |
| 295 | `image.uploaded` | staff/i18n/catalog.ts | Catalog, product editor | تم رفع الصورة. | Photo uploaded. |  |
| 296 | `image.pick` | staff/i18n/catalog.ts | Catalog, product editor | اختر صورة أولاً. | Choose a photo first. |  |
| 297 | `stock.none` | staff/i18n/catalog.ts | Catalog, product editor | لا يوجد مخزون مسجل. | No stock recorded. |  |
| 298 | `stock.line` | staff/i18n/catalog.ts | Catalog, product editor | في المخزن {onHand}، محجوز {reserved}، متاح {available} | On hand {onHand}, reserved {reserved}, available {available} |  |
| 299 | `stock.form` | staff/i18n/catalog.ts | Catalog, product editor | مخزون {sku} | Stock for {sku} |  |
| 300 | `stock.change` | staff/i18n/catalog.ts | Catalog, product editor | التغيير (+ أو -) | Change by (+ or -) |  |
| 301 | `stock.save` | staff/i18n/catalog.ts | Catalog, product editor | حفظ المخزون | Save stock |  |
| 302 | `stock.saved` | staff/i18n/catalog.ts | Catalog, product editor | تم حفظ المخزون. | Stock saved. |  |
| 303 | `stock.invalid` | staff/i18n/catalog.ts | Catalog, product editor | أدخل عدداً صحيحاً غير الصفر. | Enter a whole number that is not zero. |  |
| 304 | `editor.error` | staff/i18n/catalog.ts | Catalog, product editor | تعذّر تحميل المنتج. | Could not load the item. | Wording |
| 305 | `editor.back` | staff/i18n/catalog.ts | Catalog, product editor | العودة إلى المنتجات | Back to products |  |
| 306 | `editor.product` | staff/i18n/catalog.ts | Catalog, product editor | المنتج | Product |  |
| 307 | `editor.category` | staff/i18n/catalog.ts | Catalog, product editor | الصنف | Category | Wording |
| 308 | `editor.choose` | staff/i18n/catalog.ts | Catalog, product editor | اختر | Choose |  |
| 309 | `editor.nameEn` | staff/i18n/catalog.ts | Catalog, product editor | الاسم (بالإنجليزية) | Name (English) |  |
| 310 | `editor.nameAr` | staff/i18n/catalog.ts | Catalog, product editor | الاسم (بالعربية) | Name (Arabic) |  |
| 311 | `editor.descEn` | staff/i18n/catalog.ts | Catalog, product editor | الوصف (بالإنجليزية) | Description (English) |  |
| 312 | `editor.descAr` | staff/i18n/catalog.ts | Catalog, product editor | الوصف (بالعربية) | Description (Arabic) |  |
| 313 | `editor.save` | staff/i18n/catalog.ts | Catalog, product editor | حفظ | Save |  |
| 314 | `editor.saved` | staff/i18n/catalog.ts | Catalog, product editor | تم الحفظ. | Saved. |  |
| 315 | `editor.attributesError` | staff/i18n/catalog.ts | Catalog, product editor | الخصائص: سطر واحد لكل مفتاح=قيمة. | Attributes need one key=value per line. |  |
| 316 | `editor.itemAdded` | staff/i18n/catalog.ts | Catalog, product editor | تمت إضافة الصنف. | Item added. |  |
| 317 | `editor.status` | staff/i18n/catalog.ts | Catalog, product editor | الحالة: {status} | Status: {status} |  |
| 318 | `editor.archive` | staff/i18n/catalog.ts | Catalog, product editor | أرشفة | Archive |  |
| 319 | `editor.restore` | staff/i18n/catalog.ts | Catalog, product editor | استعادة | Restore |  |
| 320 | `editor.publish` | staff/i18n/catalog.ts | Catalog, product editor | انشر | Publish |  |
| 321 | `editor.published` | staff/i18n/catalog.ts | Catalog, product editor | تم النشر. المنتج الآن في المتجر. | Published. The product is now in the store. |  |
| 322 | `editor.confirmDelete` | staff/i18n/catalog.ts | Catalog, product editor | تأكيد الحذف | Confirm delete |  |
| 323 | `editor.keep` | staff/i18n/catalog.ts | Catalog, product editor | إبقاء | Keep |  |
| 324 | `editor.delete` | staff/i18n/catalog.ts | Catalog, product editor | حذف المنتج | Delete product |  |
| 325 | `editor.items` | staff/i18n/catalog.ts | Catalog, product editor | الأصناف | Items |  |
| 326 | `editor.addItemForm` | staff/i18n/catalog.ts | Catalog, product editor | إضافة صنف | Add item |  |
| 327 | `editor.sku` | staff/i18n/catalog.ts | Catalog, product editor | رمز الصنف | SKU | Wording |
| 328 | `editor.fulfillment` | staff/i18n/catalog.ts | Catalog, product editor | طريقة التنفيذ | Fulfillment |  |
| 329 | `editor.attributes` | staff/i18n/catalog.ts | Catalog, product editor | الخصائص | Attributes |  |
| 330 | `editor.addItem` | staff/i18n/catalog.ts | Catalog, product editor | إضافة صنف | Add item |  |
| 331 | `editor.usedArchived` | staff/i18n/catalog.ts | Catalog, product editor | هذا المنتج مستخدم، لذلك تمت أرشفته بدل حذفه. | This product is used, so it was archived instead. |  |
| 332 | `variant.priceInvalid` | staff/i18n/catalog.ts | Catalog, product editor | أدخل السعر بالدينار الكويتي بثلاث خانات عشرية كحد أقصى. | Enter a price in KWD with up to 3 decimals. |  |
| 333 | `variant.priceSaved` | staff/i18n/catalog.ts | Catalog, product editor | تم حفظ السعر. | Price saved. |  |
| 334 | `variant.saved` | staff/i18n/catalog.ts | Catalog, product editor | تم حفظ الصنف. | Item saved. |  |
| 335 | `variant.deleted` | staff/i18n/catalog.ts | Catalog, product editor | تم حذف الصنف. | Item deleted. |  |
| 336 | `variant.usedArchived` | staff/i18n/catalog.ts | Catalog, product editor | هذا الصنف مستخدم، لذلك تمت أرشفته بدل حذفه. | This item is used, so it was archived instead. |  |
| 337 | `variant.price` | staff/i18n/catalog.ts | Catalog, product editor | السعر: {price} | Price: {price} |  |
| 338 | `variant.notSet` | staff/i18n/catalog.ts | Catalog, product editor | غير محدد | not set |  |
| 339 | `variant.priceForm` | staff/i18n/catalog.ts | Catalog, product editor | سعر {sku} | Price for {sku} |  |
| 340 | `variant.newPrice` | staff/i18n/catalog.ts | Catalog, product editor | السعر الجديد (د.ك) | New price (KWD) |  |
| 341 | `variant.savePrice` | staff/i18n/catalog.ts | Catalog, product editor | حفظ السعر | Save price |  |
| 342 | `variant.attributesForm` | staff/i18n/catalog.ts | Catalog, product editor | خصائص {sku} | Attributes for {sku} |  |
| 343 | `variant.saveAttributes` | staff/i18n/catalog.ts | Catalog, product editor | حفظ الخصائص | Save attributes |  |
| 344 | `variant.delete` | staff/i18n/catalog.ts | Catalog, product editor | حذف | Delete |  |
| 345 | `err.unknown` | staff/i18n/errors.ts | Error messages, all screens | حدث خطأ غير متوقع (رقم الخطأ: {status}). حاول مرة ثانية، وإذا تكرر بلّغ المسؤول. | Something unexpected went wrong (error number {status}). Try again, and if it keeps happening tell the administrator. |  |
| 346 | `err.network` | staff/i18n/errors.ts | Error messages, all screens | تعذّر الوصول إلى الخادم. تحقّق من الاتصال ثم حاول مجدداً. | The server could not be reached. Check the connection and try again. |  |
| 347 | `err.signedOut` | staff/i18n/errors.ts | Error messages, all screens | انتهت الجلسة. سجّل الدخول من جديد. | Your session has ended. Sign in again. |  |
| 348 | `err.notFound` | staff/i18n/errors.ts | Error messages, all screens | هذا العنصر لم يعد موجوداً، ربما حُذف. ارجع إلى القائمة. | This item no longer exists. It may have been deleted. Go back to the list. |  |
| 349 | `err.forbidden` | staff/i18n/errors.ts | Error messages, all screens | دورك لا يسمح بهذا الإجراء. اطلب من مالك المتجر تنفيذه. | You do not have permission for this action. Ask the store owner to do it. |  |
| 350 | `err.tooMany` | staff/i18n/errors.ts | Error messages, all screens | محاولات كثيرة. انتظر بضع دقائق ثم حاول مجدداً. | Too many attempts. Wait a few minutes, then try again. |  |
| 351 | `err.invalid` | staff/i18n/errors.ts | Error messages, all screens | بعض القيم غير صالحة. راجع الحقول وحاول مجدداً. | Some values are not valid. Check the fields and try again. |  |
| 352 | `err.invalidImage` | staff/i18n/errors.ts | Error messages, all screens | الصورة غير صالحة. استخدم ملف PNG أو JPEG لا يزيد عن 5 ميغابايت، وأبعاده بين 16 و4096 بكسل. | The photo is not valid. Use a PNG or JPEG file up to 5 MB, between 16 and 4096 pixels. |  |
| 353 | `err.imagesUnavailable` | staff/i18n/errors.ts | Error messages, all screens | تخزين الصور غير مهيّأ على هذا الخادم، لذلك لا يمكن حفظ الصور. | Photo storage is not set up on this server, so photos cannot be saved. |  |
| 354 | `err.loginTaken` | staff/i18n/errors.ts | Error messages, all screens | اسم الدخول مستخدم لحساب آخر. اختر اسماً غيره. | This login name is used by another account. Choose a different one. |  |
| 355 | `conflict.sku_taken` | staff/i18n/errors.ts | Error messages, all screens | رقم الـ SKU مستخدم لصنف ثاني. غيّر الرقم أو عدّل الصنف الموجود. | This SKU is used by another item. Change the number, or edit the existing item. | Wording |
| 356 | `conflict.sku_taken.named` | staff/i18n/errors.ts | Error messages, all screens | رقم الـ SKU ‏({sku}) مستخدم لصنف ثاني. غيّر الرقم أو عدّل الصنف الموجود. | The SKU ({sku}) is used by another item. Change the number, or edit the existing item. | Wording |
| 357 | `conflict.slug_taken` | staff/i18n/errors.ts | Error messages, all screens | المعرّف مستخدم لمنتج ثاني. اختر معرّف غيره. | This slug is used by another product. Choose a different slug. | Wording |
| 358 | `conflict.code_taken` | staff/i18n/errors.ts | Error messages, all screens | الرمز مستخدم لسجل آخر. اختر رمزاً غيره. | This code is used by another record. Choose a different code. |  |
| 359 | `conflict.duplicate` | staff/i18n/errors.ts | Error messages, all screens | يوجد سجل بنفس القيمة. غيّر القيمة وحاول مجدداً. | A record with the same value already exists. Change the value and try again. |  |
| 360 | `conflict.stale` | staff/i18n/errors.ts | Error messages, all screens | تغيّر هذا العنصر بعد أن فتحته. افتحه من جديد وكرّر تعديلك. | This item changed after you opened it. Open it again and repeat your change. |  |
| 361 | `conflict.version_conflict` | staff/i18n/errors.ts | Error messages, all screens | يجب أن يكون الإصدار الجديد أحدث من الحالي. | The new version must be later than the current one. |  |
| 362 | `conflict.reference_missing` | staff/i18n/errors.ts | Error messages, all screens | سجل مرتبط غير موجود. اخترْه من جديد. | A linked record does not exist. Choose it again. | Wording |
| 363 | `conflict.reference_archived` | staff/i18n/errors.ts | Error messages, all screens | السجل المرتبط محذوف أو مؤرشف. استعده أولاً أو اختر غيره. | The linked record is deleted or archived. Restore it first, or choose another. |  |
| 364 | `conflict.no_active_item` | staff/i18n/errors.ts | Error messages, all screens | ما في صنف فعّال بهذا المنتج. أضف صنفاً أو استعد صنفاً ثم انشر. | This product has no active item. Add an item or restore one, then publish. | Wording |
| 365 | `conflict.no_price` | staff/i18n/errors.ts | Error messages, all screens | ما في سعر لأي صنف فعّال. حدّد سعراً لصنف ثم انشر. | No active item has a price yet. Set a price on an item, then publish. | Wording |
| 366 | `conflict.archived_product` | staff/i18n/errors.ts | Error messages, all screens | هذا المنتج محذوف. استعده أولاً. | This product is deleted. Restore it first. | Wording |
| 367 | `conflict.draft_product` | staff/i18n/errors.ts | Error messages, all screens | هذا المنتج مسودة. استخدم زر «انشر» لعرضه في المتجر. | This product is a draft. Use Publish to put it in the store. |  |
| 368 | `conflict.variant_archived` | staff/i18n/errors.ts | Error messages, all screens | هذا الصنف مؤرشف. استعده أولاً. | This item is archived. Restore it first. |  |
| 369 | `conflict.variant_mismatch` | staff/i18n/errors.ts | Error messages, all screens | هذا الصنف لا يتبع هذا المنتج. | This item does not belong to this product. |  |
| 370 | `conflict.has_active_children` | staff/i18n/errors.ts | Error messages, all screens | لهذا التصنيف تصنيفات فرعية فعّالة. أرشفها أولاً. | This category has active sub-categories. Archive them first. | Wording |
| 371 | `conflict.category_cycle` | staff/i18n/errors.ts | Error messages, all screens | لا يمكن وضع التصنيف تحت نفسه أو تحت أحد تصنيفاته الفرعية. | A category cannot be placed under itself or under its own sub-categories. | Wording |
| 372 | `conflict.image_limit` | staff/i18n/errors.ts | Error messages, all screens | للمنتج 10 صور وهذا هو الحد الأقصى. أزل صورة أولاً. | The product already has the maximum of 10 photos. Remove one first. |  |
| 373 | `conflict.out_of_range` | staff/i18n/errors.ts | Error messages, all screens | رقم أكبر أو أصغر من المسموح. أدخل قيمة ضمن الحد. | A number is too large or too small. Enter a value within the limit. |  |
| 374 | `conflict.unchanged` | staff/i18n/errors.ts | Error messages, all screens | القيمة نفس القيمة الحالية. | The value is the same as the current one. |  |
| 375 | `conflict.insufficient_stock` | staff/i18n/errors.ts | Error messages, all screens | المخزون لا يكفي لهذا التغيير. أدخل كمية أقل. | There is not enough stock for this change. Enter a smaller quantity. |  |
| 376 | `conflict.location_inactive` | staff/i18n/errors.ts | Error messages, all screens | موقع المخزون هذا غير فعّال. | This stock location is not active. |  |
| 377 | `conflict.dropshipping_variant` | staff/i18n/errors.ts | Error messages, all screens | هذا الصنف بنمط الشحن المباشر، فلا يحتفظ بمخزون. غيّر نمطه إلى المستودع لإضافة كمية. | This item is dropshipping, so it holds no stock. Change its mode to Warehouse to add a quantity. | Wording |
| 378 | `conflict.mode_conflict` | staff/i18n/errors.ts | Error messages, all screens | لا يمكن تغيير نمط الصنف وهو مرتبط بعروض موردين فعّالة أو بمخزون. عالجها أولاً. | The item mode cannot change while it has active supplier offers or stock. Resolve them first. |  |
| 379 | `conflict.operation_key_conflict` | staff/i18n/errors.ts | Error messages, all screens | أُرسل هذا الطلب سابقاً بقيم مختلفة. حدّث الشاشة وأدخله من جديد. | This request was already sent with different values. Reload the screen and enter it again. |  |
| 380 | `conflict.already_granted` | staff/i18n/errors.ts | Error messages, all screens | لهذا الشخص صلاحية الوصول لهذا الموقع من قبل. | This person already has access to this location. |  |
| 381 | `conflict.already_revoked` | staff/i18n/errors.ts | Error messages, all screens | هذه الصلاحية أُزيلت من قبل. | This access was already removed. |  |
| 382 | `conflict.self_grant` | staff/i18n/errors.ts | Error messages, all screens | لا يمكنك منح الصلاحية لنفسك. اطلب من مالك آخر. | You cannot grant access to yourself. Ask another owner. |  |
| 383 | `conflict.not_staff` | staff/i18n/errors.ts | Error messages, all screens | هذه الصلاحية لحسابات الموظفين فقط. | Only staff accounts can get this access. |  |
| 384 | `conflict.holds_stock` | staff/i18n/errors.ts | Error messages, all screens | الموقع ما زال فيه مخزون. انقل المخزون خارجه أولاً. | This location still holds stock. Move the stock out first. |  |
| 385 | `conflict.no_cost` | staff/i18n/errors.ts | Error messages, all screens | عرض المورّد بلا تكلفة صالحة. أضف تكلفة أولاً. | The supplier offer has no valid cost. Add a cost first. |  |
| 386 | `conflict.cost_expired` | staff/i18n/errors.ts | Error messages, all screens | انتهت صلاحية التكلفة. أدخل تاريخاً لاحقاً. | The cost has already expired. Enter a later date. |  |
| 387 | `conflict.exceeds_credits` | staff/i18n/errors.ts | Error messages, all screens | مبلغ الاسترجاع أكبر من الدفعات المؤكدة لهذا الطلب. | The refund is larger than the verified payments of this order. | H/legal, Wording |
| 388 | `conflict.own_request` | staff/i18n/errors.ts | Error messages, all screens | لا يمكنك الموافقة على استرجاع طلبته بنفسك. | You cannot approve a refund you requested. | Wording |
| 389 | `conflict.wrong_state` | staff/i18n/errors.ts | Error messages, all screens | الطلب ليس في الخطوة المناسبة لهذا الإجراء. | The request is not in the right step for this action. |  |
| 390 | `conflict.reference_exists` | staff/i18n/errors.ts | Error messages, all screens | لهذا الاسترجاع مرجع تحويل من قبل. | This refund already has a transfer reference. |  |
| 391 | `conflict.wallet_inactive` | staff/i18n/errors.ts | Error messages, all screens | هذه المحفظة ليست النسخة الفعّالة. اختر المحفظة الفعّالة. | This wallet is not the active version. Choose the active wallet. |  |
| 392 | `orders.forbidden` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | ليست لديك صلاحية لعرض هذه القائمة. | You do not have permission to see this list. |  |
| 393 | `orders.error` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | تعذّر تحميل الطلبات. | Could not load the orders. |  |
| 394 | `orders.detailForbidden` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | ليست لديك صلاحية لعرض هذا الطلب. | You do not have permission to see this order. |  |
| 395 | `orders.detailError` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | تعذّر تحميل الطلب. | Could not load the order. |  |
| 396 | `orders.backToList` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | العودة إلى الطلبات | Back to orders |  |
| 397 | `orders.order` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | الطلب | Order |  |
| 398 | `orders.message` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | الرسالة | Message |  |
| 399 | `orders.payment` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | الدفع | Payment |  |
| 400 | `orders.fulfillment` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | التنفيذ | Fulfillment |  |
| 401 | `orders.delivery` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | التسليم | Delivery |  |
| 402 | `orders.holds` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | حجوزات المخزون | Stock holds |  |
| 403 | `orders.sku` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | رمز الصنف | SKU | Wording |
| 404 | `orders.name` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | الاسم | Name |  |
| 405 | `orders.qty` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | الكمية | Qty |  |
| 406 | `orders.lineTotal` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | إجمالي السطر | Line total |  |
| 407 | `orders.items` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | بنود الطلب | Order items |  |
| 408 | `orders.reference` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | الرقم المرجعي | Reference |  |
| 409 | `orders.open` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | فتح {reference} | Open {reference} |  |
| 410 | `orders.emptyFinance` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | لا توجد طلبات. تظهر الطلبات الجديدة هنا إلى أن يتم التحقق من دفعها. | No orders. New orders appear here until their payment is verified. |  |
| 411 | `orders.emptySales` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | لا توجد طلبات بعد. تظهر الطلبات هنا بعد أن تؤكد المالية الدفع. | No orders yet. Orders appear here after Finance confirms the payment. |  |
| 412 | `orders.count` | staff/i18n/orders.ts | Finance inbox, Sales queue, order detail | {count} طلب | {count} orders | Plural |
| 413 | `refunds.amountInvalid` | staff/i18n/refunds.ts | Refunds | أدخل المبلغ بالدينار الكويتي بثلاث خانات عشرية كحد أقصى. | Enter the amount as KWD with up to three decimals. |  |
| 414 | `refunds.requestForm` | staff/i18n/refunds.ts | Refunds | طلب استرداد | Request a refund |  |
| 415 | `refunds.orderReference` | staff/i18n/refunds.ts | Refunds | الرقم المرجعي للطلب | Order reference |  |
| 416 | `refunds.reason` | staff/i18n/refunds.ts | Refunds | السبب | Reason |  |
| 417 | `refunds.shortage` | staff/i18n/refunds.ts | Refunds | يُحسب المبلغ من حالات عجز المورد. | The amount is worked out from the supplier failures. | H/legal |
| 418 | `refunds.amount` | staff/i18n/refunds.ts | Refunds | المبلغ (د.ك) | Amount (KWD) |  |
| 419 | `refunds.request` | staff/i18n/refunds.ts | Refunds | اطلب الاسترداد | Request refund |  |
| 420 | `refunds.recordForm` | staff/i18n/refunds.ts | Refunds | تسجيل التحويل للطلب {reference} | Record transfer for {reference} |  |
| 421 | `refunds.result` | staff/i18n/refunds.ts | Refunds | النتيجة | Result |  |
| 422 | `refunds.wallet` | staff/i18n/refunds.ts | Refunds | رمز المحفظة | Wallet code |  |
| 423 | `refunds.transferReference` | staff/i18n/refunds.ts | Refunds | مرجع التحويل | Transfer reference |  |
| 424 | `refunds.proof` | staff/i18n/refunds.ts | Refunds | صورة الإثبات | Proof image |  |
| 425 | `refunds.saveResult` | staff/i18n/refunds.ts | Refunds | حفظ النتيجة | Save result |  |
| 426 | `refunds.approveFinance` | staff/i18n/refunds.ts | Refunds | موافقة المالية | Approve as Finance |  |
| 427 | `refunds.approveOwner` | staff/i18n/refunds.ts | Refunds | موافقة المالك | Approve as Owner |  |
| 428 | `refunds.record` | staff/i18n/refunds.ts | Refunds | تسجيل التحويل | Record transfer |  |
| 429 | `refunds.title` | staff/i18n/refunds.ts | Refunds | المرتجعات | Refunds | Wording |
| 430 | `refunds.forbidden` | staff/i18n/refunds.ts | Refunds | ليست لديك صلاحية لعرض المرتجعات. | You do not have permission to see refunds. | Wording |
| 431 | `refunds.error` | staff/i18n/refunds.ts | Refunds | تعذّر تحميل المرتجعات. | Could not load the refunds. | Wording |
| 432 | `refunds.order` | staff/i18n/refunds.ts | Refunds | الطلب | Order |  |
| 433 | `refunds.amountCol` | staff/i18n/refunds.ts | Refunds | المبلغ | Amount |  |
| 434 | `refunds.reasonCol` | staff/i18n/refunds.ts | Refunds | السبب | Reason |  |
| 435 | `refunds.empty` | staff/i18n/refunds.ts | Refunds | لا توجد مرتجعات. استخدم النموذج أعلاه لطلب مرتجع. | No refunds. Use the form above to request one. | Wording |
| 436 | `refunds.count` | staff/i18n/refunds.ts | Refunds | {count} مرتجع | {count} refunds | Wording, Plural |
| 437 | `reports.forbidden` | staff/i18n/reports.ts | Reports | ليست لديك صلاحية لعرض التقارير. | You do not have permission to see the reports. |  |
| 438 | `reports.error` | staff/i18n/reports.ts | Reports | تعذّر تحميل التقرير. | Could not load the report. |  |
| 439 | `reports.period` | staff/i18n/reports.ts | Reports | الفترة | Period |  |
| 440 | `reports.receipts` | staff/i18n/reports.ts | Reports | المقبوضات | Receipts |  |
| 441 | `reports.refunds` | staff/i18n/reports.ts | Reports | المرتجعات | Refunds | Wording |
| 442 | `reports.expenses` | staff/i18n/reports.ts | Reports | المصروفات | Expenses |  |
| 443 | `reports.supplierCost` | staff/i18n/reports.ts | Reports | تكلفة الموردين | Supplier cost |  |
| 444 | `reports.profit` | staff/i18n/reports.ts | Reports | الربح | Profit |  |
| 445 | `reports.noPostings` | staff/i18n/reports.ts | Reports | لا توجد قيود في هذه الفترة. | No postings in this period. |  |
| 446 | `reports.supplier` | staff/i18n/reports.ts | Reports | المورد | Supplier |  |
| 447 | `reports.orders` | staff/i18n/reports.ts | Reports | الطلبات | Orders |  |
| 448 | `reports.confirmedQty` | staff/i18n/reports.ts | Reports | الكمية المؤكدة | Confirmed qty |  |
| 449 | `reports.confirmedCost` | staff/i18n/reports.ts | Reports | التكلفة المؤكدة | Confirmed cost |  |
| 450 | `reports.receivedQty` | staff/i18n/reports.ts | Reports | الكمية المستلمة | Received qty |  |
| 451 | `reports.unreceivedQty` | staff/i18n/reports.ts | Reports | الكمية غير المستلمة | Unreceived qty |  |
| 452 | `reports.failedQty` | staff/i18n/reports.ts | Reports | الكمية الفاشلة | Failed qty |  |
| 453 | `reports.noOpenRefunds` | staff/i18n/reports.ts | Reports | لا توجد مرتجعات مفتوحة. | No open refunds. | Wording |
| 454 | `reports.order` | staff/i18n/reports.ts | Reports | الطلب | Order |  |
| 455 | `reports.amount` | staff/i18n/reports.ts | Reports | المبلغ | Amount |  |
| 456 | `reports.age` | staff/i18n/reports.ts | Reports | العمر (ساعات) | Age (hours) |  |
| 457 | `reports.title` | staff/i18n/reports.ts | Reports | التقارير | Reports |  |
| 458 | `reports.periodForm` | staff/i18n/reports.ts | Reports | فترة التقرير | Report period |  |
| 459 | `reports.from` | staff/i18n/reports.ts | Reports | من | From |  |
| 460 | `reports.to` | staff/i18n/reports.ts | Reports | إلى | To |  |
| 461 | `reports.groupBy` | staff/i18n/reports.ts | Reports | التجميع حسب | Group by |  |
| 462 | `reports.month` | staff/i18n/reports.ts | Reports | شهر | Month |  |
| 463 | `reports.day` | staff/i18n/reports.ts | Reports | يوم | Day |  |
| 464 | `reports.show` | staff/i18n/reports.ts | Reports | عرض | Show |  |
| 465 | `reports.revenue` | staff/i18n/reports.ts | Reports | الإيرادات والربح | Revenue and profit |  |
| 466 | `reports.csv` | staff/i18n/reports.ts | Reports | تنزيل القيود (CSV) | Download postings (CSV) |  |
| 467 | `reports.openRefunds` | staff/i18n/reports.ts | Reports | المرتجعات المفتوحة | Open refunds | Wording |
| 468 | `reports.suppliers` | staff/i18n/reports.ts | Reports | مطابقة الموردين | Supplier reconciliation |  |
| 469 | `staff.title` | staff/i18n/shell.ts | Shell, all screens | لوحة الموظفين | Store staff |  |
| 470 | `staff.skip` | staff/i18n/shell.ts | Shell, all screens | انتقل إلى المحتوى | Skip to content | Unused |
| 471 | `staff.signOut` | staff/i18n/shell.ts | Shell, all screens | تسجيل الخروج | Sign out |  |
| 472 | `staff.language` | staff/i18n/shell.ts | Shell, all screens | English | العربية |  |
| 473 | `staff.unreachable` | staff/i18n/shell.ts | Shell, all screens | تعذّر الاتصال بالخادم. | Could not reach the server. |  |
| 474 | `staff.sections` | staff/i18n/shell.ts | Shell, all screens | الأقسام | Sections |  |
| 475 | `common.loading` | staff/i18n/shell.ts | Shell, all screens | جارٍ التحميل | Loading |  |
| 476 | `common.retry` | staff/i18n/shell.ts | Shell, all screens | أعد المحاولة | Retry |  |
| 477 | `common.back` | staff/i18n/shell.ts | Shell, all screens | رجوع | Back |  |
| 478 | `common.cancel` | staff/i18n/shell.ts | Shell, all screens | إلغاء | Cancel |  |
| 479 | `common.previous` | staff/i18n/shell.ts | Shell, all screens | السابق | Previous |  |
| 480 | `common.next` | staff/i18n/shell.ts | Shell, all screens | التالي | Next |  |
| 481 | `common.open` | staff/i18n/shell.ts | Shell, all screens | فتح | Open |  |
| 482 | `common.all` | staff/i18n/shell.ts | Shell, all screens | الكل | All |  |
| 483 | `common.status` | staff/i18n/shell.ts | Shell, all screens | الحالة | Status |  |
| 484 | `common.total` | staff/i18n/shell.ts | Shell, all screens | الإجمالي | Total |  |
| 485 | `common.actions` | staff/i18n/shell.ts | Shell, all screens | الإجراءات | Actions |  |
| 486 | `tab.catalog` | staff/i18n/shell.ts | Navigation tabs | الكتالوج | Catalog | Wording |
| 487 | `tab.finance` | staff/i18n/shell.ts | Navigation tabs | صندوق المالية | Finance inbox |  |
| 488 | `tab.sales` | staff/i18n/shell.ts | Navigation tabs | طلبات المبيعات | Sales queue |  |
| 489 | `tab.refunds` | staff/i18n/shell.ts | Navigation tabs | المرتجعات | Refunds | Wording |
| 490 | `tab.reports` | staff/i18n/shell.ts | Navigation tabs | التقارير | Reports |  |
| 491 | `tab.audit` | staff/i18n/shell.ts | Navigation tabs | سجل التدقيق | Audit |  |
| 492 | `tab.catalog.hint` | staff/i18n/shell.ts | Navigation tabs | أضف وعدّل المنتجات والأصناف والأسعار والصور. | Add and edit products, items, prices and pictures. | Wording |
| 493 | `tab.finance.hint` | staff/i18n/shell.ts | Navigation tabs | طلبات بانتظار الدفع. افتح الطلب لمراجعة تحويل المحفظة. | Orders waiting for payment. Open one to check the wallet transfer. |  |
| 494 | `tab.sales.hint` | staff/i18n/shell.ts | Navigation tabs | طلبات مدفوعة جاهزة لمتابعة المبيعات. | Paid orders ready for Sales to follow up. |  |
| 495 | `tab.refunds.hint` | staff/i18n/shell.ts | Navigation tabs | اطلب المرتجعات ووافق عليها وسجّلها بالدينار الكويتي. | Request, approve and record refunds in KWD. | Wording |
| 496 | `tab.reports.hint` | staff/i18n/shell.ts | Navigation tabs | تقارير الإيرادات والتكلفة والموردين لفترة محددة. | Revenue, cost and supplier reports for a period. |  |
| 497 | `tab.audit.hint` | staff/i18n/shell.ts | Navigation tabs | من فعل ماذا، وأحداث الأمان. | Who did what, and the security events. |  |
| 498 | `tab.none` | staff/i18n/shell.ts | Navigation tabs | حسابك لا يملك أقساماً بعد. اطلب ذلك من مالك المتجر. | Your account has no sections yet. Ask the store owner. |  |
| 499 | `signin.title` | staff/i18n/shell.ts | Staff sign in | تسجيل دخول الموظفين | Staff sign in |  |
| 500 | `signin.login` | staff/i18n/shell.ts | Staff sign in | اسم الدخول | Login |  |
| 501 | `signin.password` | staff/i18n/shell.ts | Staff sign in | كلمة المرور | Password |  |
| 502 | `signin.code` | staff/i18n/shell.ts | Staff sign in | رمز المصادقة | Authenticator code |  |
| 503 | `signin.submit` | staff/i18n/shell.ts | Staff sign in | دخول | Sign in |  |
| 504 | `signin.tooMany` | staff/i18n/shell.ts | Staff sign in | محاولات كثيرة. انتظر ثم أعد المحاولة. | Too many attempts. Wait and try again. |  |
| 505 | `signin.failed` | staff/i18n/shell.ts | Staff sign in | فشل تسجيل الدخول. تحقق من البيانات والرمز. | Sign in failed. Check the details and the code. |  |
| 506 | `stepup.label` | staff/i18n/shell.ts | Fresh-code prompt | التأكيد برمز جديد | Confirm with a new code |  |
| 507 | `stepup.text` | staff/i18n/shell.ts | Fresh-code prompt | هذا التغيير يحتاج إلى رمز مصادقة جديد. | This change needs a fresh authenticator code. |  |
| 508 | `stepup.rejected` | staff/i18n/shell.ts | Fresh-code prompt | لم يُقبل الرمز. | The code was not accepted. |  |
| 509 | `stepup.confirm` | staff/i18n/shell.ts | Fresh-code prompt | تأكيد | Confirm |  |
| 510 | `status.OPEN` | staff/i18n/statuses.ts | Status labels, all screens | مفتوح | Open |  |
| 511 | `status.CANCELLED` | staff/i18n/statuses.ts | Status labels, all screens | ملغي | Cancelled |  |
| 512 | `status.CLOSED` | staff/i18n/statuses.ts | Status labels, all screens | مغلق | Closed |  |
| 513 | `status.ORDER_CREATED` | staff/i18n/statuses.ts | Status labels, all screens | تم إنشاء الطلب | Order created |  |
| 514 | `status.AWAITING_WHATSAPP_MESSAGE` | staff/i18n/statuses.ts | Status labels, all screens | بانتظار رسالة واتساب | Waiting for the WhatsApp message |  |
| 515 | `status.MESSAGE_MANUALLY_CONFIRMED` | staff/i18n/statuses.ts | Status labels, all screens | تم تأكيد الرسالة | Message confirmed |  |
| 516 | `status.CONTACT_IN_PROGRESS` | staff/i18n/statuses.ts | Status labels, all screens | التواصل جارٍ | Contact in progress |  |
| 517 | `status.CONTACT_EXCEPTION` | staff/i18n/statuses.ts | Status labels, all screens | مشكلة في التواصل | Contact problem |  |
| 518 | `status.AWAITING_WALLET_INSTRUCTIONS` | staff/i18n/statuses.ts | Status labels, all screens | بانتظار تعليمات المحفظة | Waiting for wallet details |  |
| 519 | `status.AWAITING_TRANSFER` | staff/i18n/statuses.ts | Status labels, all screens | بانتظار التحويل | Waiting for the transfer |  |
| 520 | `status.CUSTOMER_CLAIMED_TRANSFER` | staff/i18n/statuses.ts | Status labels, all screens | العميل أبلغ بالتحويل | Customer says paid | Wording |
| 521 | `status.FINANCE_REVIEW` | staff/i18n/statuses.ts | Status labels, all screens | مراجعة المالية | Finance review |  |
| 522 | `status.PAID_VERIFIED` | staff/i18n/statuses.ts | Status labels, all screens | مدفوع ومؤكد | Paid and verified |  |
| 523 | `status.UNDERPAID` | staff/i18n/statuses.ts | Status labels, all screens | مدفوع أقل من المطلوب | Underpaid |  |
| 524 | `status.OVERPAID` | staff/i18n/statuses.ts | Status labels, all screens | مدفوع أكثر من المطلوب | Overpaid |  |
| 525 | `status.PAYMENT_EXCEPTION` | staff/i18n/statuses.ts | Status labels, all screens | مشكلة في الدفع | Payment problem |  |
| 526 | `status.REFUND_DUE` | staff/i18n/statuses.ts | Status labels, all screens | مرتجع مستحق | Refund due | Wording |
| 527 | `status.PARTIAL_REFUND` | staff/i18n/statuses.ts | Status labels, all screens | مرتجع جزئي | Partly refunded | Wording |
| 528 | `status.REFUNDED` | staff/i18n/statuses.ts | Status labels, all screens | تم الاسترداد | Refunded |  |
| 529 | `status.WAITING_FINANCE` | staff/i18n/statuses.ts | Status labels, all screens | بانتظار المالية | Waiting for Finance |  |
| 530 | `status.SALES_REVIEW` | staff/i18n/statuses.ts | Status labels, all screens | مراجعة المبيعات | Sales review |  |
| 531 | `status.AWAITING_SUPPLIER` | staff/i18n/statuses.ts | Status labels, all screens | بانتظار المورد | Waiting for the supplier |  |
| 532 | `status.PREPARING` | staff/i18n/statuses.ts | Status labels, all screens | قيد التجهيز | Preparing |  |
| 533 | `status.READY_FOR_PICKUP` | staff/i18n/statuses.ts | Status labels, all screens | جاهز للاستلام | Ready for pickup |  |
| 534 | `status.READY_FOR_DELIVERY` | staff/i18n/statuses.ts | Status labels, all screens | جاهز للتوصيل | Ready for delivery |  |
| 535 | `status.HANDED_OFF` | staff/i18n/statuses.ts | Status labels, all screens | سُلِّم للتوصيل | Handed to delivery | Wording |
| 536 | `status.DELIVERED` | staff/i18n/statuses.ts | Status labels, all screens | تم التوصيل | Delivered | Wording |
| 537 | `status.PARTIAL_EXCEPTION` | staff/i18n/statuses.ts | Status labels, all screens | تأخر جزئي | Partly delayed |  |
| 538 | `status.PICKUP` | staff/i18n/statuses.ts | Status labels, all screens | استلام من المكتب | Pickup |  |
| 539 | `status.DELIVERY` | staff/i18n/statuses.ts | Status labels, all screens | توصيل | Delivery |  |
| 540 | `status.ACTIVE` | staff/i18n/statuses.ts | Status labels, all screens | نشط | Active |  |
| 541 | `status.ARCHIVED` | staff/i18n/statuses.ts | Status labels, all screens | مؤرشف | Archived | Wording |
| 542 | `status.DRAFT` | staff/i18n/statuses.ts | Status labels, all screens | مسودة | Draft |  |
| 543 | `status.REQUESTED` | staff/i18n/statuses.ts | Status labels, all screens | مطلوب | Requested |  |
| 544 | `status.APPROVED_FINANCE` | staff/i18n/statuses.ts | Status labels, all screens | وافقت المالية | Approved by Finance |  |
| 545 | `status.OWNER_APPROVAL_REQUIRED` | staff/i18n/statuses.ts | Status labels, all screens | يحتاج موافقة المالك | Needs owner approval |  |
| 546 | `status.APPROVED_OWNER` | staff/i18n/statuses.ts | Status labels, all screens | وافق المالك | Approved by the owner |  |
| 547 | `status.TRANSFER_SENT` | staff/i18n/statuses.ts | Status labels, all screens | تم إرسال التحويل | Transfer sent |  |
| 548 | `status.VERIFIED_COMPLETE` | staff/i18n/statuses.ts | Status labels, all screens | مكتمل | Completed |  |
| 549 | `status.UNKNOWN` | staff/i18n/statuses.ts | Status labels, all screens | غير معروف | Unknown |  |
| 550 | `status.FAILED` | staff/i18n/statuses.ts | Status labels, all screens | فشل | Failed |  |
| 551 | `status.OVERPAYMENT` | staff/i18n/statuses.ts | Status labels, all screens | دفع زائد | Overpayment |  |
| 552 | `status.LATE_PAYMENT` | staff/i18n/statuses.ts | Status labels, all screens | دفع متأخر | Late payment |  |
| 553 | `status.CANCELLED_ORDER` | staff/i18n/statuses.ts | Status labels, all screens | طلب ملغي | Cancelled order |  |
| 554 | `status.SUPPLIER_SHORTAGE` | staff/i18n/statuses.ts | Status labels, all screens | نقص عند المورد | Supplier shortage |  |
| 555 | `status.FAILED_DELIVERY` | staff/i18n/statuses.ts | Status labels, all screens | فشل التوصيل | Failed delivery |  |
| 556 | `status.PAYMENT_ERROR` | staff/i18n/statuses.ts | Status labels, all screens | خطأ في الدفع | Payment error |  |
| 557 | `status.LEGAL_REMEDY` | staff/i18n/statuses.ts | Status labels, all screens | تعويض قانوني | Legal remedy | H/legal |
| 558 | `status.WAREHOUSE` | staff/i18n/statuses.ts | Status labels, all screens | مستودع | Warehouse |  |
| 559 | `status.DROPSHIPPING` | staff/i18n/statuses.ts | Status labels, all screens | شحن من المورد | Dropshipping | Wording |
| 560 | `status.HYBRID` | staff/i18n/statuses.ts | Status labels, all screens | مختلط | Hybrid |  |
| 561 | `status.SUCCEEDED` | staff/i18n/statuses.ts | Status labels, all screens | نجح | Succeeded |  |
| 562 | `status.DENIED` | staff/i18n/statuses.ts | Status labels, all screens | مرفوض | Denied |  |
| 563 | `status.INFO` | staff/i18n/statuses.ts | Status labels, all screens | معلومة | Info |  |
| 564 | `status.WARNING` | staff/i18n/statuses.ts | Status labels, all screens | تحذير | Warning |  |
| 565 | `status.HIGH` | staff/i18n/statuses.ts | Status labels, all screens | عالية | High |  |
| 566 | `status.CRITICAL` | staff/i18n/statuses.ts | Status labels, all screens | حرجة | Critical |  |
