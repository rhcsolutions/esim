# esim.heimman.com

eSIM Heimman: travel eSIMs: the store (34 languages besides English, 14 currencies), the private install and payment pages, a page where a company's manager buys eSIMs for its workers, and the admin that orders eSIMs from Firsty, sells them through Stripe and Revolut, and reports to the owner by email and Telegram.

It took over the eSIM pages that used to live on rhcsolutions.com.

## What is where

| Address | What it is |
|---|---|
| `/` | Public page: use a gift code, or choose a destination |
| `/i/<token>` | A customer's private install page (QR code, install links) |
| `/paid/<token>` | Where a buyer waits after paying |
| `/esim/france`, `/de/esim/france` | The plans of one destination, with an address for each language |
| `/account/register` | How a customer buys: register (name, email, country), confirm the address with an emailed code, choose a plan, pay, get the QR code on screen and by email |
| `/account` | Customer account: my eSIMs with the data left, orders, name, country, email address, password, devices, a copy of their data, deleting the account. Signing in is an emailed code, or a password for those who set one |
| `/account/plan/<order>` | Add a plan to an eSIM the customer has, or ask to cancel one that is not installed |
| `/terms` | The terms of service that customers accept when registering |
| `/privacy` | The privacy policy. It names only the services that are switched on |
| `/admin` | eSIMs: orders, gift codes, requests, alerts, payments (Stripe, Revolut, refunds), rate card and price list |
| `/admin/pictures` | The front page’s pictures (made by themselves or uploaded), and pictures for the destinations’ pages, made with Google Gemini (Nano Banana) and shown once approved. Super admins only |
| `/admin/settings` | Selling (Firsty, eSIM Access, store, Stripe, Revolut, Google Gemini), customers (Zoho CRM, privacy), messages (email, Telegram), protection and development (Turnstile, GitHub), each with a test button. Super admins only |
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

## Plans in Stripe and Revolut

Every plan on the price list is kept as a product in Stripe, with its price as the default price: new plans, changed prices and plans taken off sale follow within a minute. A restricted Stripe key needs **Products: Write** and **Prices: Write** for it; without them selling goes on, and `/admin` says what is missing. The price list here decides, and nothing is read back. Revolut has no product list for one-time sales, so there each order carries the plan as a line.

## Zoho CRM

Off until it is switched on in Settings. Then every registered customer becomes a contact and every payment of theirs a deal, within a minute; refunds move the deal to the lost stage, and deleting an account deletes the contact made for it (one you already had stays). Nothing is read back from Zoho, and what companies buy for their workers is not sent. To connect, make a Self Client in Zoho's API console; the steps are next to the fields in Settings.

## Personal data

Customers download and delete their data themselves. Once a day the app removes what is past its time: IP addresses after 30 days, unpaid checkouts after 90, answered requests after a year, names on payment records after the years set in Settings (7 by default). Fill in the company's legal name and address under Settings, Privacy.

## First set-up: the move from rhcsolutions.com

1. Deploy this repository to the site. `/healthz` should say `ready`.
2. In the admin of rhcsolutions.com, open the eSIMs page and press **Move**. It sends this app its settings and records in one signed message, and the old pages start forwarding here.
3. Press **Open the eSIM admin** there. You arrive signed in on the Account page: set a password, turn on two-step sign-in, then press **Finish the move**. From then on this app accepts nothing from rhcsolutions.com.
4. Turn on alerts, Stripe and Revolut on `/admin` when you want them: each registers this address with that service.
5. Paste Firsty's rate card on `/admin` under Payments and prices, set the multiplier, and press **Price all plans**. While no way to pay is on, the store shows prices and takes requests.

The form on the public page is protected by Cloudflare Turnstile. The widget's hostname list in Cloudflare has to include this address, or the form's button never switches on.

## Safety rules for anyone working on this

- With live Firsty, eSIM Access and Stripe settings, every order is a real eSIM paid from the Firsty balance and every checkout a real charge. Test only with made-up settings and stand-ins for Firsty, eSIM Access, Stripe, Revolut, Brevo and Telegram.
- This repository is public: no secrets, customer data or personal details in it, ever.
