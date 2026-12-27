# esim.heimman.com

Travel eSIMs for RHC Solutions customers: the store (28 languages besides English, 14 currencies), the private install and payment pages, a page where a company's manager buys eSIMs for its workers, and the admin that orders eSIMs from Firsty, sells them through Stripe and Revolut, and reports to the owner by email and Telegram.

It took over the eSIM pages that used to live on rhcsolutions.com.

## What is where

| Address | What it is |
|---|---|
| `/` | Public page: use a gift code, ask for an eSIM, or buy one by card |
| `/i/<token>` | A customer's private install page (QR code, install links) |
| `/paid/<token>` | Where a buyer waits after paying |
| `/esim/france`, `/de/esim/france` | The plans of one destination, with an address for each language |
| `/account` | Customer account: my eSIMs with the data left, orders, name, devices. Signing in is an emailed code, no password |
| `/admin` | eSIMs: orders, gift codes, requests, alerts, payments (Stripe, Revolut, refunds), rate card and price list |
| `/admin/settings` | Selling (Firsty, store, Stripe, Revolut), messages (email, Telegram), protection and development (Turnstile, GitHub), each with a test button. Super admins only |
| `/admin/account` | Your profile, password, two-step sign-in, language and currency, devices. For super admins also people and companies |
| `/admin/company` | For a company's manager: one order for many workers, by card, Revolut or on account |
| `/healthz` | `{"state":"preparing"｜"ready"｜"failed"}`, for checking a deploy |

## Running it

Node 24 or later. No other service is needed: the database is SQLite, built into Node.

```bash
npm install
npm run dev          # http://localhost:3012
npm test             # unit tests (no network)
npm run typecheck
```

On the server, pm2 runs `app.js` (see `ecosystem.config.js`). **A deploy is: put the new code in place and restart the process.** On start it installs the packages when `package-lock.json` changed, builds when the source changed, and then serves on `PORT`. While it does that, visitors get a short "back in a minute" page and `/healthz` says which step it is on. If a new version does not build, the version before it keeps running and `/healthz` says so.

## Sync with GitHub

A second pm2 process, `esim-sync` (`scripts/auto-sync.sh`), commits edits made on the server, merges `main` from GitHub and pushes, every 15 minutes. Edits are committed only when they are at least 5 minutes old, hold no secret, and pass the type check and the tests. It never restarts the app, so code merged from GitHub goes live at the next restart. What it did, or why it stopped: `pm2 logs esim-sync`. To pause it: `pm2 stop esim-sync`.

## Data and settings

Everything is in `data/esim.db` (owner-only, never committed): settings and secrets, admin accounts, customer accounts, orders, gift codes, requests, prices, purchases. A copy is made once a day in `data/backups/` and the last 14 are kept. **Back up the `data` folder**; nothing else on the server needs to be kept.

There are no `.env` files. Settings are edited on `/admin/settings`; secrets are never shown again after saving.

## First set-up: the move from rhcsolutions.com

1. Deploy this repository to the site. `/healthz` should say `ready`.
2. In the admin of rhcsolutions.com, open the eSIMs page and press **Move**. It sends this app its settings and records in one signed message, and the old pages start forwarding here.
3. Press **Open the eSIM admin** there. You arrive signed in on the Account page: set a password, turn on two-step sign-in, then press **Finish the move**. From then on this app accepts nothing from rhcsolutions.com.
4. Turn on alerts, Stripe and Revolut on `/admin` when you want them: each registers this address with that service.
5. Paste Firsty's rate card on `/admin` under Payments and prices, set the multiplier, and press **Price all plans**. While no way to pay is on, the store shows prices and takes requests.

The form on the public page is protected by Cloudflare Turnstile. The widget's hostname list in Cloudflare has to include this address, or the form's button never switches on.

## Safety rules for anyone working on this

- With live Firsty and Stripe settings, every order is a real eSIM paid from the Firsty balance and every checkout a real charge. Test only with made-up settings and stand-ins for Firsty, Stripe, Revolut, Brevo and Telegram.
- This repository is public: no secrets, customer data or personal details in it, ever.
