# Store

This is an online store I am building for Kuwait. It sells general things: clothes, shoes, beauty, home, electronics, toys and more.

The site works in Arabic and English. All prices are in KWD.

It is not live yet. The code works on my machine with test data only. What is left before launch is in the [launch checklist](docs/operations/launch-checklist.md).

## How it works

There is no card payment in the first release. The customer pays by wallet, and a person checks the money.

1. The customer adds items to the cart and signs in with a phone number.
2. They confirm the order. The items are held for them for a limited time.
3. The site opens WhatsApp with a ready message to Finance. The customer presses send.
4. Finance sends the wallet details, and the customer transfers the money.
5. Finance checks that the money really arrived, then confirms it in the system.
6. The order goes to Sales, and they prepare it for pickup or delivery.

Google and Apple sign in are not connected yet.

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
```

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

The first one saves the login and password in `~/.store-dev/dev.owner.env`. The second one shows the 6 digit code. You can use `finance` or `sales` instead of `owner`.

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

If you want to understand the project, start with [release-v1.5.md](docs/architecture/release-v1.5.md). Some older docs talk about Jordan, USD and Visa. That was the old plan, so ignore it.
