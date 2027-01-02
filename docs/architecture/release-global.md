# Global edition

Owner change request, 2026-12-29. This is the current design of the `global` branch. Where an older document says something else, this page wins.

The global edition is a separate store. It is not the Kuwait store, and it does not share its market, currency, database or settings. The other documents in this folder were written for the Kuwait release. They stay as history because the design of stock, permissions, audit and refunds is still the same.

## What the owner asked for

| ID | Requirement |
|---|---|
| GL01 | Accept payment in Jordanian dinars (JOD) and US dollars (USD) |
| GL02 | Sell to any country |
| GL03 | Allow sign-in with Google |
| GL04 | Accept online payment through the PayPal sandbox |
| GL05 | Nothing in this edition is specific to Kuwait |

The owner said "dinar". Jordanian dinar is an assumption that the owner has been told about.

## Money

- Amounts are integers in the smallest unit: 1 JOD = 1000 fils, 1 USD = 100 cents. Database and API names that end in `fils` hold cents when the currency is USD.
- Each item has its own JOD price and its own USD price. The store never converts one to the other. The staff form suggests a dollar price at 1 USD = 0.709 JOD, and the owner can change it.
- An item without a USD price is not for sale in dollars.
- An order has one currency, fixed when it is confirmed. Its payment and its refund use the same currency.
- Reports show one currency at a time. Supplier costs and store expenses are kept in JOD.
- The automatic refund limit is set in JOD, so a refund in dollars always needs the owner.

## Countries and delivery

- The customer picks the country, then types the city, street and other details. The country is stored on the order. The address is encrypted.
- Inside Jordan, the carrier collects the delivery fee on receipt.
- Outside Jordan, the price does not include shipping, customs or taxes. The customer is told this before confirming, and the shipping cost is agreed on WhatsApp.
- Phone sign-in accepts every country code.

## Google sign-in

- The browser gets a signed token from Google. The API checks its signature with Google's public keys, its audience, its expiry and a one-time nonce.
- A verified phone is still required before an order.

## PayPal

- Sandbox only, and only for orders in USD. The card or PayPal login is typed on PayPal, never in this store.
- The API creates the PayPal order from the saved total. The browser never sends an amount.
- An order is paid only after the API has checked the status, amount, currency and order with PayPal. Repeating the request does not charge or record twice.
- A stock hold is not released while a payment is being checked, for up to one day.
- Finance cannot record a PayPal payment by hand.
- Setup and limits: [online-services.md](../setup/online-services.md).
- Private test copy online from a home computer: [online-from-home.md](../setup/online-from-home.md).

## Open before launch

- International shipping: the price, the carrier, the countries it covers and who pays customs. Today the shipping cost is agreed by hand, and a customer can pay for the products before that.
- Products that cannot be sold or shipped to some countries, and sanctions screening.
- Consumer, privacy and tax rules of the countries sold to.
- PayPal live account, webhooks and dispute handling.
- A real SMS provider that covers many countries, with spending limits.
- Every item in the [launch checklist](../operations/launch-checklist.md) that is about hosting, security, backup and people. Its Kuwait items do not apply here.

**Limit:** local development with synthetic data. This page does not authorize real payments or a launch.
