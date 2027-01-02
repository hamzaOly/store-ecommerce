# Google sign-in and PayPal sandbox

Both are optional. Without them the store still works: phone sign-in, and wallet payment checked by Finance. Everything here is test only: PayPal accepts only its sandbox, and the API refuses to start with it while `NODE_ENV=production`.

You need [the local setup](new-machine.md) first. Run every command from the repository root.

## 1. Google client ID (free)

1. Open the [Google Cloud console](https://console.cloud.google.com/), and create a project.
2. Configure the consent screen: audience **External**, and add your own Google account as a test user.
3. Create a client: type **Web application**.
4. Under **Authorized JavaScript origins** add both `http://localhost` and `http://localhost:5173`. Google [asks for both](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) when testing on localhost. No redirect URI is needed.
5. Copy the client ID. It ends with `.apps.googleusercontent.com`. It is public. The client secret is not used, so do not store it.

## 2. PayPal sandbox app (free)

1. Open the [PayPal developer dashboard](https://developer.paypal.com/dashboard/) and switch it to **Sandbox**.
2. Create an app under **Apps & Credentials**. Copy its client ID and its secret.
3. Under **Testing Tools > Sandbox Accounts** there is a personal test account. Use it to pay. It holds test money only.

## 3. Put the values on your machine

Save the PayPal secret without showing it on the screen:

```bash
( umask 022; read -rsp 'PayPal sandbox secret: ' s && printf '%s\n' "$s" > .secrets/paypal_client_secret.txt; echo )
```

If you want Google only, make an empty file instead: `touch .secrets/paypal_client_secret.txt`, and leave `PAYPAL_CLIENT_ID` empty.

Add these lines to `.env` (Git ignores it):

```text
COMPOSE_FILE=compose.yaml:compose.online.yaml
GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com
PAYPAL_CLIENT_ID=<your-sandbox-client-id>
PUBLIC_STORE_URL=http://localhost:5173
```

Restart the API:

```bash
docker compose --profile app --profile web up -d --force-recreate app storefront staff-ui
```

## 4. Check it

- `curl -s http://localhost:5173/api/store-options` shows your Google client ID and `"paypal":true`.
- Open http://localhost:5173/sign-in. The Google button works. Use `localhost`, not `127.0.0.1`.
- After Google sign-in the store still asks for a verified phone before an order.
- Choose **USD** at the top, order a product that has a dollar price, then press **Pay with PayPal** on the order page. Sign in with the sandbox personal account.
- After the return, the order page says the payment was received, and Finance sees the order as paid.

## How a PayPal payment is confirmed

The return from PayPal proves nothing by itself. The API asks PayPal to capture the payment, then checks the status, the amount, the currency and the order. Only then is the order marked as paid. If something does not match, the payment goes to review and is never confirmed automatically. A job on the server also checks payments that were left unfinished.

## Limits

- PayPal does not support the Jordanian dinar, so only orders in US dollars can use it. See the [PayPal currency list](https://developer.paypal.com/reference/currency-codes/).
- Refunds are made by a person in the PayPal dashboard, then recorded in the staff site with the wallet code `paypal` and the PayPal reference.
- There are no webhooks yet. PayPal cannot reach a local machine. They are needed before real money.
- Real money needs a PayPal business account and a separate change. It is not only a setting.
