# A private test copy online, from your own computer

This puts a copy of the store on the internet without renting a server. Your computer runs it, and a free [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) carries the visits. You buy only a domain.

It is a demo, not a shop: payments are PayPal sandbox only, phone codes appear only in your terminal, and every page asks for one password first. Read [the limits](#limits) before you share it.

```text
visitor -> Cloudflare (HTTPS) -> tunnel -> edge (password) -> API -> PostgreSQL, Redis
```

No port is opened on your computer or your router. The tunnel can reach only the edge, never the API or the database.

You need [the local setup](new-machine.md) and [Google and PayPal sandbox](online-services.md) first, with the local store running. Run every command from the root of the folder that holds the online copy. Keep that folder separate from the one you work in, so unfinished work never goes online.

## 1. Prepare Cloudflare and the domain

1. Create a free account at [cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Buy a domain from any seller, and add it to Cloudflare on the **Free** plan. Cloudflare shows two nameservers. Put them in the settings of the domain at the seller. Wait until Cloudflare shows the domain as **Active**.
3. Open **Networking > Tunnels > Create Tunnel**, and give it a name such as `store-home`.
4. Cloudflare shows a command that ends with a long text after `--token`. You need only that text in step 2. Do not run the command, and do not send the token to anyone: it lets its holder answer for your site.
5. In the tunnel, add two **Published application** routes:

| Hostname | Service |
|---|---|
| `shop.<your-domain>` | `http://edge:8080` |
| `staff.<your-domain>` | `http://edge:8080` |

## 2. Create the copy

```bash
infrastructure/online/online.sh setup       # asks for the two addresses
infrastructure/online/online.sh build       # builds the images
infrastructure/online/online.sh copy-data   # products, photos, orders and staff logins
infrastructure/online/online.sh token       # paste the tunnel token; it stays hidden
infrastructure/online/online.sh start
```

Run `copy-data` before the first `start`. It copies only into an empty database, and it changes nothing in the local store. The staff logins stay the same.

Show the password of the site:

```bash
infrastructure/online/online.sh password
```

## 3. Allow the address in Google

In the Google client, under **Authorized JavaScript origins**, add `https://shop.<your-domain>`. PayPal needs no change.

## 4. Check it

- Open `https://shop.<your-domain>` on a phone that is not on your Wi-Fi. It asks for a name and a password, and shows nothing before that.
- After the password, the products and the photos appear.
- Sign in with Google, then verify a phone number. The code is in `online.sh codes`.
- `https://staff.<your-domain>` shows the staff sign-in after the same password.

## Every day

| Command | What it does |
|---|---|
| `online.sh stop` | Takes the site offline. The data stays, and it also stays offline after a restart of the computer. |
| `online.sh start` | Brings it back. |
| `online.sh status` | Shows what runs. |
| `online.sh codes` | Shows the phone codes of the last 15 minutes. |
| `online.sh new-password` | Replaces the site password. Use it when you want to end someone's access. |
| `online.sh backup` | Saves the database and the photos in `~/store-backups/online`. |
| `online.sh update` | Backs up, builds and starts new code. |

To get new code after it is merged into `global`:

```bash
git fetch origin && git switch --detach origin/global
infrastructure/online/online.sh update
```

To change an address, edit `~/.store-online/online.env`, run `start`, and change the route in Cloudflare and the origin in Google.

## Keep it running

- The computer must stay on, awake and connected. When it is off, the site is off.
- The services come back by themselves after a crash. To bring them back after a restart of the computer, before you log in, allow it once. Docker [asks for this](https://docs.docker.com/engine/security/rootless/tips/) in rootless mode:

```bash
systemctl --user enable docker
sudo loginctl enable-linger "$USER"
```

## Optional: a second lock

Cloudflare Access can ask visitors for a code sent to an email you chose, before they even reach the password. Open **Zero Trust > Access controls > Applications > Create new application > Self-hosted and private**, add the public hostname, and add an **Allow** policy with the emails. The password stays on either way, so a mistake in this setting does not open the site.

## Limits

- **No real sales.** The copy runs in development mode, because the sandbox and the codes in the log are refused in production. This is why the password must stay. Real sales need live PayPal, a real sender for phone codes, legal texts and a proper server.
- Visitors cannot finish phone verification alone. You read the code and give it to them.
- One password is shared by everyone. There is no limit on wrong tries at the edge; the password is long and random for that reason.
- Cloudflare ends HTTPS, so it can see the traffic.
- Private files are in `~/.store-online`: the site password, the database passwords, the token and the encryption keys. Git never sees them. Without the encryption keys a backup cannot be fully read, so keep a safe copy of that folder too.
- Backups are on the same disk, are not encrypted, and have no restore command yet. Copy them to another place.
- The copy and the local store share the same PayPal sandbox app and the same encryption keys. After the copy, their data goes separate ways.
