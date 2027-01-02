# Store

This is an online store I am building that sells to any country. It sells general things: clothes, shoes, beauty, home, electronics, toys and more.

The site works in Arabic and English. The customer can shop in Jordanian dinars or US dollars.

It is not live yet. The code works on my machine with test data only. What is left before launch is in the [global edition](docs/architecture/release-global.md#open-before-launch).

## How it works

There are two ways to pay: PayPal for orders in dollars (test mode only for now), or a wallet transfer that a person checks.

1. The customer picks dinars or dollars, adds items to the cart and signs in with Google or a phone number.
2. They choose the country, type the address and confirm the order. The items are held for them for a limited time.
3. **With PayPal:** they pay on PayPal's page. The server checks the payment with PayPal, then marks the order as paid.
4. **With a wallet:** the site opens WhatsApp with a ready message to Finance. The customer presses send.
   Finance sends the wallet details, and the customer transfers the money. Finance checks that the money really arrived, then confirms it.
5. The order goes to Sales, and they prepare it for pickup or delivery.

Google and PayPal are off until you add your own free keys: [how to set them up](docs/setup/online-services.md).

To show a private test copy on the internet from your own computer: [online from home](docs/setup/online-from-home.md).

There are two sites:

- **Store:** what the customer sees.
- **Staff:** where we add products, confirm payments, handle orders and refunds, and see reports.

## What I used

- React, TypeScript, Vite and Tailwind for both sites
- NestJS and Prisma for the API
- PostgreSQL for the data
- Redis for rate limits
- Docker Compose to run everything

I built it with Claude Code. I make the decisions and review the work.

## Run it

You need Linux, Docker and Docker Compose. I use Ubuntu with rootless Docker. You don't need Node, it runs inside Docker.

**1. Get the code**

```bash
git clone https://github.com/hamzaOly/store-ecommerce.git
cd store-ecommerce
git switch global
```

This version has its own containers and database (`store-world`). It uses the same ports as the other version, so stop that one first.

**2. Make the secrets**

Run the script in [step 5 of the setup guide](docs/setup/new-machine.md#5-secrets). It makes the passwords and keys in `.secrets/`. Never commit this folder.

**3. Install the packages**

```bash
docker compose --profile tools build api
docker compose --profile tools -f compose.yaml -f compose.tooling.yaml run --rm --no-deps api npm ci
docker compose --profile tools -f compose.yaml -f compose.tooling.yaml run --rm --no-deps web npm ci
```

**4. Build it and set up the database**

```bash
docker compose up -d --wait postgres redis
docker compose --profile tools run --rm --no-deps api sh -c 'npm run prisma:generate && npm run build && npm run db:deploy'
docker compose --profile tools run --rm --no-deps web sh -c 'npm run build && npm run build:staff'
```

If you want some demo products:

```bash
docker compose --profile tools run --rm --no-deps api npm run db:seed-demo -- --synthetic
```

**5. Start it**

```bash
docker compose --profile app --profile web up -d app storefront staff-ui
```

- Store: http://localhost:5173
- Staff: http://localhost:5174/staff.html

No real SMS is sent. The sign in code is in the app log:

```bash
docker compose logs app | grep OTP
```

**6. Make a staff login**

```bash
infrastructure/dev/staff-login.sh setup owner
infrastructure/dev/staff-login.sh code owner
```

The first one saves the login and password in `~/.store-world/dev.owner.env`. The second one shows the 6 digit code. You can use `finance` or `sales` instead of `owner`.

**Stop it**

```bash
docker compose --profile app --profile web down
```

Your data stays. Don't add `-v`, it deletes the database.

## Tests

```bash
docker compose --profile tools run --rm --no-deps api npm test
docker compose --profile tools run --rm --no-deps web npm test
```

The database and browser tests are explained in the [API](apps/api/README.md) and [storefront](apps/storefront/README.md) READMEs.

## Where things are

| Folder | What is in it |
|---|---|
| `apps/api` | The API and the database migrations |
| `apps/storefront` | The store and the staff site |
| `infrastructure` | Docker, backup and production files |
| `docs/architecture` | How the system is designed, and why |
| `docs/operations` | Launch checklist and runbooks |

If you want to understand the project, start with [release-global.md](docs/architecture/release-global.md). The other docs were written for an older version for one country. Use them only for the parts that did not change.
