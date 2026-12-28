# CLAUDE.md

Notes for AI assistants working in this repository. README.md is the overview; this file is the rules.

## What this is

A standalone Next.js app (App Router, React 19, TypeScript 7, Tailwind 4) that sells and manages travel eSIMs at esim.heimman.com. It was moved out of the rhcsolutions.com site in December 2026. **This repository is public**: never commit secrets, customer data, internal hostnames or personal details.

## Hard rules

- **Never order, charge or register anything against live Firsty or Stripe while testing.** With live settings every eSIM order is real and paid, and every checkout a real charge. The same goes for eSIM Access, which has no test account at all: every order, top-up and cancellation there is real. And for Gemini: each picture is charged. Only the front page’s pictures are asked for by themselves (`heroTick()`, at the owner’s wish), with at most 16 tries a set; nothing else asks for one by itself or tries again. Test on a private copy (`ESIM_DATA_DIR` pointing at a scratch folder) with made-up settings and a stand-in that answers Firsty, eSIM Access, Stripe, Revolut, Brevo, Telegram and Gemini. A Firsty test account holds 25 eSIMs in all: never order in a loop or a test suite.
- **No `.env` files.** Every setting and secret is a row in the `settings` table of `data/esim.db`, read with `getSecret()` (`src/lib/settings.ts`) and edited on `/admin/settings` (`src/lib/settings-fields.ts` is the one list of editable fields). Secret fields are text inputs masked with `.adm-secret-mask`, never `type="password"` (browsers would autofill them), and are never sent back to the page whole: only their first and last 4 characters (`secretEnds()`), and nothing of one shorter than 16.
- **Cost prices and the price multiplier stay in the database** (`rate_card` table, `PRICE_MULTIPLIER`), and so do the prices set from the market (`market_targets`), which go before the multiplier. This repository is public: never write them in code, tests, docs or a commit message.
- **npm only**, one `package-lock.json`. The build-time packages (TypeScript, Tailwind) are in `dependencies` on purpose: the server installs and builds by itself, whatever mode npm runs in.
- **`app.js` stays a CommonJS loader and `ecosystem.config.js` is the server's**: pm2 runs `app.js`, which starts `server.mjs`. Don't add `"type": "module"` to package.json (it breaks the pm2 config file).
- **Edits on the server are committed and pushed to the public repository by themselves** (`scripts/auto-sync.sh`, pm2 process `esim-sync`, every 15 minutes). Keep scratch files out of this folder.
- **Search engines are the owner's switch** (`SEARCH_ENGINES` in Settings, off by default; `src/lib/seo.ts`). Only the store pages follow it: `/`, `/esim/<place>`, the same under `/<language>/`, `sitemap.xml` and `llms.txt`. Accounts, install links, payments, the admin and `/api` are always `noindex` (`next.config.mjs`). The only outside hosts are Cloudflare Turnstile and, when the owner fills in an ID, Google Analytics and Tag Manager, only on the pages `countable()` in `src/lib/track.ts` names. At the owner's wish (2026-12-28) the Analytics tag is on the store pages from the start with all storage refused (`src/components/GoogleTag.tsx`, Google's advanced consent mode), may set cookies only after a yes, and is gone after a no. On sign-in and registration, and for Tag Manager everywhere, nothing loads before a yes (`src/components/Analytics.tsx`). The CSP in `next.config.mjs` lets Google in on those pages alone. Never load it where the address is a secret (`/i`, `/paid`, `?code=`) or in accounts and the admin.

## Layout

| Concern | Path |
|---|---|
| Start-up: install, build, serve, `/healthz` | `app.js`, `server.mjs` |
| Database (node:sqlite), daily copy | `src/lib/db.ts` |
| Settings | `src/lib/settings.ts`, `src/lib/settings-fields.ts` |
| Accounts, roles, companies, invitations, sessions, throttling | `src/lib/auth.ts`, `src/lib/totp.ts` |
| Customer accounts (registration, emailed code, optional password, own cookie and tables) | `src/lib/customers.ts`, `src/lib/customer-input.ts`, `src/lib/account-emails.ts`, `src/app/(public)/account/*`, `src/app/api/account/*` |
| Terms of service (English only; describes what the store really does) | `src/app/(public)/terms` |
| Privacy: the page, how long things are kept, erasing | `src/app/(public)/privacy`, `src/lib/retention.ts`, `applyRetention()` and `eraseRecords()` in `src/lib/firsty/store.ts` |
| Zoho CRM (client, and what is sent) | `src/lib/zoho.ts`, `src/lib/crm.ts` |
| Plans as products in Stripe | `productsTick()` in `src/lib/firsty/payments.ts` |
| The move from rhcsolutions.com | `src/lib/main-site.ts`, `src/app/api/setup/*`, `src/app/admin/enter` |
| Firsty, orders, gift codes, payments, alerts, report | `src/lib/firsty/*` |
| eSIM Access, the second supplier: client, keys, alerts by a secret address | `src/lib/firsty/esimaccess.ts`, `src/lib/firsty/access.ts`, `src/app/api/esim/access-webhook/[token]` |
| Currencies, exchange rates, business offer | `src/lib/fx.ts`, `src/lib/store-settings.ts` |
| Rate card and pricing the catalogue | `src/lib/firsty/rate-card*.ts`, `priceCatalogue()` in `payments.ts` |
| Version and checks on GitHub | `src/lib/github.ts` |
| Search engines and AI: titles, keywords, structured data, addresses per language | `src/lib/seo.ts`, `src/proxy.ts`, `src/app/{robots.txt,sitemap.xml,llms.txt}` |
| Payment logos: follow the Payment methods page in Stripe, by currency | `src/lib/pay-methods.ts`, `public/pay`; the footer's one-colour set `public/pay-mono` is made by `node scripts/pay-mono.mjs` |
| Name and logo of the store (eSIM Heimman) | `src/lib/brand.ts`, `public/logo.png`, its symbol `public/logo-mark.png` and the PNGs made from it; symbols of the same set in `public/icons` |
| Prices of other stores, prices set from them, the comparison on the front page | `src/lib/firsty/market.ts`, `src/components/PriceCompare.tsx` |
| Pictures at the top of the front page: ten for all year, ten new ones a month before each event, made and shown by themselves, or uploaded by the owner (a square one is a drawing without a place; `HERO_AUTO` off: a reminder instead) | `src/lib/hero-sets.ts` (scenes and days), `src/lib/hero.ts`, `src/components/HeroCarousel.tsx` |
| Pictures of the destinations (Gemini, “Nano Banana”): made and approved by a super admin, files in `data/pictures` | `src/lib/gemini.ts`, `src/lib/place-pictures.ts`, `src/lib/place-prompt.ts`, `src/app/admin/(in)/pictures`, `src/app/pictures/[id]` |
| Contact form: to the owner's Telegram with what we know about the customer, not stored | `src/app/(public)/contacts`, `contactOwner()` in `src/lib/firsty/register.ts` |
| Store and public pages | `src/app/(public)/*`, `src/components/Store*.tsx`, `src/components/EsimRegister.tsx` |
| Admin screens | `src/app/admin/(in)/*` (signed-in only), `src/app/admin/login` |
| Admin frame and left menu (links to each part by id) | `src/app/admin/(in)/AdminShell.tsx` |
| Endpoints | `src/app/api/*` |
| Sync with GitHub | `scripts/*` |
| Translations (34 languages, English fallback); the automatic translator and the owner's corrections, in the `translations` table | `i18n/*.json`, `src/lib/i18n.ts`, `src/lib/translate.ts`, `src/app/admin/(in)/translations` |
| Daily report and backup clock | `src/instrumentation.ts` |

## Things that bite

- **Customer pages are Material Design 3** (`rh-*` in `globals.css`): the window's full width, an 8px grid, one left edge, `.rh-split` for a heading beside its form, `.rh-card`, `.rh-choice`, `.rh-field`. Reuse these before adding a class. Icons come from `react-icons/md`; fonts and icons are served from here.
- **The comparison shows what was seen on other stores' pages**, with the day. Never put in a price that was not read from a page, and collect the rows anew when they get old.
- **Every route is bundled with its own copy of each module.** Anything that must be one per process (the database handle, the Firsty client) is kept on `globalThis`. For the same reason, never test an error with `instanceof` when it may come from a shared object: use `isFirstyError()`. An unanswered Firsty order must stay "no answer yet" (`unknownOutcome`), never "refused", or "Try again" could order twice.
- **Admin endpoints check the session themselves** with `adminOf(request)` / `adminEmail(request)`; `src/proxy.ts` only reads the language from the address and protects nothing. `adminOf` also refuses a changing request that comes from another site.
- **Sign-in gives the same answer for every wrong detail**, and throttles: 5 wrong tries per account, 20 per address, 15 minutes. Passwords are scrypt hashes; a two-step code works once.
- **Customers and admins never mix.** A customer (`customerOf(request)`, `currentCustomer()`) has no role and no admin rights. Their account shows everything ordered for its email address, so an address must be proven with an emailed code: when registering, and again before an account moves to another address (`changeCustomerEmail`). Never save an address any other way. A signed-in session is not enough reason to show another address's orders.
- **The move is one-way.** Until the owner presses "Finish the move" on `/admin/account`, the app accepts an import and one-time entry links signed by rhcsolutions.com (its public key is read from that site; nothing is typed). Afterwards `openEnvelope()` refuses everything, for good. Webhook signing secrets are never moved: alerts and card payment are registered again from this app.
- **Three roles** (`src/lib/auth.ts`): `super` (everything), `operator` (orders, requests, gift codes), `manager` (one company's page only). Endpoints use `superOf`, `adminOf`/`adminEmail` or `managerOf`; `accountOf` lets anyone signed in through and is only for a person's own account. A manager's company comes from the session, never from the request.
- **Buying needs a finished registration** (`canBuy()`: name, country, and the terms of the current `TERMS_VERSION`; after a change `termsDue()` customers are asked again in their account and before buying, and what they accepted before stays in `terms_before`) and takes the name and address from the account, never from the request. The store pages stay open to everyone.
- **A code works for one purpose** (`signin`, `confirm:<id>`, `email:<id>`). Password, address and deletion need a sign-in or confirmation from the last 15 minutes (`isConfirmed`).
- **Adding a plan is a purchase with `extends_order`**: it orders no eSIM, and Firsty's packages are read first so a repeat never adds it twice. Firsty cannot swap a plan, only add one.
- **A customer can only ask to cancel.** The owner accepts, the eSIM is ended at Firsty first, then everything paid for it is refunded. Ending cannot be undone, and Firsty documents no credit for it.
- **New personal data needs four places**: the privacy page, the data copy (`api/account/data`), `eraseRecords()` and `applyRetention()`. Change `TERMS_VERSION` when the wording changes.
- **Zoho and Stripe products are compared, not queued**: each minute what should be there is compared with what was sent. Nothing is read back.
- **The customer pays what the page showed.** The browser sends the price it displayed, the server works it out again, and a difference is answered 409. Prices are listed in one currency and converted with the ECB's rates; rates older than 10 days are not used.
- **A Revolut delivery is only a hint**: the order is read from Revolut before anything is believed.
- **Changing a Turnstile key turns the check on the admin sign-in off**, so a wrong key cannot lock the owner out.
- **eSIM Access is one more eSIM type** (`ACCESS_VARIANT`), branched on in `src/lib/firsty/index.ts` only; everything else calls the same functions for both suppliers. It is used only while Firsty is live. It takes an order first and prepares the eSIM afterwards: such an order stays `esim_ordered` without an error to the owner, and `accessTick()` finishes it with the same number. Its answers are HTTP 200 even when it refuses, only listed plans can be added to an eSIM (`addableTo()`), and what a plan costs is shown to super admins only.
- **Orders keep their idempotency keys**, a purchase orders exactly one eSIM (a company order is a batch: one payment, one purchase per worker), and the activation code is never stored: it is read from Firsty for each view of an install page.
- **Firsty has no API for prices, the balance or invoices.** Its rate card is pasted by the owner, and prices are the owner's own list; money in the daily report is from our own records.
- **Never answer 502 or 504 with a message.** The site is behind Cloudflare, which replaces the body of those answers with its own error page, so the visitor or the admin never sees why (seen on the live address, 2026-12-26). When another service (Firsty, Stripe, the main site) failed, answer **424** with the JSON message.
- **Cloudflare may add its own analytics script** (`static.cloudflareinsights.com`) to the pages at the edge. The CSP blocks it, which shows as one console error per page. That is the intended outcome; the switch for it is in Cloudflare, not here. Don't add the host to the CSP.
- **A new text goes into `i18n/strings.json`** and best into every dictionary too (the test asks for it). What a dictionary lacks is translated by `translateTick()` with the owner's Gemini key and kept in the database; a correction made in the admin goes before the dictionary. Only our own texts are ever sent.
- A build goes into `.next-build` and replaces `.next` only when it succeeded (`ESIM_BUILD_DIR` in `next.config.mjs`).

## Checks before a change is done

```bash
npm run typecheck && npm test && npm run build
```

Then run the app on a private port with a scratch data folder and a stand-in for the outside services, and try the change for real.
