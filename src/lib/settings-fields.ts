// The settings the owner edits on /admin/settings: one list for the page and
// for the endpoint that saves them. Secrets are never sent back to the page whole.
import { CURRENCIES } from './fx';
import { GEMINI_MODELS } from './gemini';
import { isNif } from './nif';
import { ZOHO_REGIONS } from './zoho';

export interface SettingField {
  key: string;
  label: string;
  hint?: string;
  secret?: boolean;
  choices?: { value: string; label: string }[];
  /** Returns what is wrong with a value, or '' when it is fine. */
  check?: (value: string) => string;
}

export interface SettingGroup {
  id: string;
  /** The heading this part stands under. */
  section: string;
  title: string;
  about: string;
  /** How to set it up, one step per line. Links are written [text](https://…). */
  steps: string[];
  /** The wording of the button that tries the saved settings. */
  test?: string;
  fields: SettingField[];
}

const email = (v: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'That email address does not look right.');

const number = (min: number, max: number, what: string) => (v: string) => (/^\d{1,4}(\.\d{1,2})?$/.test(v) && Number(v) >= min && Number(v) <= max ? '' : `Enter ${what}, from ${min} to ${max}.`);
const SELL = 'Selling';
const CUSTOMERS = 'Customers';
const MESSAGES = 'Messages';
const GUARD = 'Protection and development';

export const SETTING_GROUPS: SettingGroup[] = [
  {
    id: 'firsty',
    section: SELL,
    title: 'Firsty',
    test: 'Test the connection',
    about: 'The account eSIMs are ordered from. Create the pair in the Firsty partner area under Integration, API credentials. Test and Live are separate accounts, each with its own pair.',
    steps: [
      'Sign in to the Firsty partner area: [Live](https://partner-area.firsty.app/) or [Test](https://partner-area.test.firsty.app/). They are separate accounts.',
      'Open Integration, API credentials, and create a client ID and secret.',
      'Below, choose the same account, paste both, and press Save. If the fields are locked, turn off alerts on the [eSIMs page](/admin#firsty-alerts) first.',
      'Press “Test the connection”, then turn on alerts on the [eSIMs page](/admin#firsty-alerts). Firsty then reports each install and activation here.',
      'On the Live account every eSIM is paid from your Firsty balance: keep credit on it, in the partner area.',
    ],
    fields: [
      { key: 'FIRSTY_MODE', label: 'Account', choices: [{ value: 'test', label: 'Test' }, { value: 'live', label: 'Live (orders are real and paid)' }] },
      { key: 'FIRSTY_CLIENT_ID', label: 'Client ID', check: (v) => (/^[A-Za-z0-9_.-]{2,100}$/.test(v) ? '' : 'That does not look like a client ID.') },
      { key: 'FIRSTY_CLIENT_SECRET', label: 'Client secret', secret: true },
    ],
  },
  {
    id: 'esimaccess',
    section: SELL,
    title: 'eSIM Access',
    test: 'Connect and test',
    about: 'A second place to buy eSIMs from, next to Firsty. Its plans appear as the eSIM type “eSIM Access” when you add a plan to the price list, make a gift code or order an eSIM, with what each one costs you. It has no test account: every order there is real and paid from your balance.',
    steps: [
      'Open an account at [eSIM Access](https://console.esimaccess.com/) and add credit to its balance.',
      'In its console, open Developer and copy the access code and the secret key. If it has a list of allowed IP addresses, add this server’s.',
      'Paste both below, press Save, then “Connect and test”. That reads the balance and turns on alerts; it orders nothing.',
      'Set Firsty to Live, if it is not: while the store is in test, eSIM Access is not used.',
      'Under [Payments and prices](/admin#firsty-payments) press “Add a plan”, choose eSIM Access, and set your price. Nothing is on sale from there until you add it. “Price all plans” only covers Firsty.',
      'Prices there can change at any time: compare what a plan costs with yours now and then. The daily report shows the balance.',
    ],
    fields: [
      { key: 'ESIMACCESS_ACCESS_CODE', label: 'Access code', secret: true, check: (v) => (/^[A-Za-z0-9_-]{8,100}$/.test(v) ? '' : 'That does not look like an access code.') },
      { key: 'ESIMACCESS_SECRET_KEY', label: 'Secret key', secret: true, check: (v) => (/^[A-Za-z0-9_-]{8,200}$/.test(v) ? '' : 'That does not look like a secret key.') },
    ],
  },
  {
    id: 'store',
    section: SELL,
    title: 'Store and business offer',
    test: 'Check the exchange rates',
    about: 'Visitors see prices in the currency of their country and can change it. Each price is worked out from the price in your list with the day’s European Central Bank rate. The prices themselves are on the eSIMs page.',
    steps: [
      'Prices: paste Firsty’s rate card and set the multiplier under [Payments and prices](/admin#firsty-payments), then press “Price all plans”.',
      'Exchange rates come by themselves from the [European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), several times a day. There is no account to make.',
      'Business offer: set from how many eSIMs it counts and the discount. Companies whose managers order here get it by themselves. Add them under [Companies](/admin/account#companies).',
      'See the result in the [store](/).',
    ],
    fields: [
      { key: 'STORE_CURRENCY', label: 'Currency when a visitor’s country has none here', choices: CURRENCIES.map((c) => ({ value: c, label: c.toUpperCase() })) },
      { key: 'FX_MARGIN', label: 'Added to the exchange rate, in percent', hint: 'Covers rate changes and conversion costs. 2 when empty.', check: number(0, 20, 'a percentage') },
      { key: 'BUSINESS_MIN', label: 'Business offer from this many eSIMs', hint: '10 when empty.', check: (v) => (/^\d{1,3}$/.test(v) && Number(v) >= 2 ? '' : 'Enter a whole number from 2 to 999.') },
      { key: 'BUSINESS_DISCOUNT', label: 'Business discount, in percent', hint: 'While empty or 0, the store invites companies to ask for an offer and names no percentage.', check: number(0, 90, 'a percentage') },
    ],
  },
  {
    id: 'search',
    section: SELL,
    title: 'Search engines and AI',
    about: 'Whether Google, Bing, ChatGPT and others may list the store. Each destination has its own page in every language, with a sitemap and a summary for AI. Accounts, install links, payments and the admin are never listed.',
    steps: [
      'Switch it on below and press Save.',
      'Cloudflare adds its own rules to robots.txt that turn AI assistants away. To let them in, open [AI Crawl Control](https://dash.cloudflare.com/?to=/:account/:zone/ai) for this domain and allow the ones you want, and turn off the managed robots.txt.',
      'Tell Google: add the site in [Search Console](https://search.google.com/search-console) and send it the address of the [sitemap](/sitemap.xml). Bing, which ChatGPT and Copilot use too: [Webmaster Tools](https://www.bing.com/webmasters).',
      'New pages take days to weeks to show up. AI assistants read [llms.txt](/llms.txt).',
    ],
    fields: [{ key: 'SEARCH_ENGINES', label: 'Show the store in search engines and AI', choices: [{ value: 'off', label: 'No' }, { value: 'on', label: 'Yes' }] }],
  },
  {
    id: 'stripe',
    section: SELL,
    title: 'Stripe',
    test: 'Test the key',
    about: 'Cards, Apple Pay, Google Pay and the other ways to pay you switch on in Stripe. A restricted key needs “Checkout Sessions: Write”, “Webhook Endpoints: Write”, “Charges and Refunds: Write”, “Products: Write” and “Prices: Write”. The signing secret is filled in when you turn on Stripe on the eSIMs page.',
    steps: [
      'Open the API keys in Stripe: [Live](https://dashboard.stripe.com/apikeys) or [Test](https://dashboard.stripe.com/test/apikeys). Use the same mode as your Firsty account.',
      'Create a restricted key with Write access to Checkout Sessions, Webhook Endpoints, Charges and Refunds, Products, and Prices. Stripe explains it in [Restricted API keys](https://docs.stripe.com/keys/restricted-api-keys).',
      'Paste the key below, press Save, then “Test the key”. The test only reads, so a missing Write right shows later, when it is first used.',
      'Choose cards, Apple Pay, Google Pay and others under [Payment methods](https://dashboard.stripe.com/settings/payment_methods) in Stripe. The logos in the store follow that page within an hour. For that, a restricted key also needs “Payment Method Configurations: Read”.',
      'Every plan on sale is kept as a product in Stripe by itself, within a minute of a change here. How far it is, and what Stripe refused, is under [Payments and prices](/admin#firsty-payments).',
      'Press “Turn on Stripe” under [Payments and prices](/admin#firsty-payments). The webhook and its signing secret are set up for you.',
    ],
    fields: [{ key: 'STRIPE_SECRET_KEY', label: 'Secret or restricted key', secret: true, check: (v) => (/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.test(v) ? '' : 'A Stripe key starts with sk_test_, sk_live_, rk_test_ or rk_live_.') }],
  },
  {
    id: 'revolut',
    section: SELL,
    title: 'Revolut Pay',
    test: 'Test the key',
    about: 'Revolut Pay and cards through Revolut Business. The secret key is in Revolut Business under Merchant, API. A sandbox account has its own key. The signing secret is filled in when you turn on Revolut on the eSIMs page.',
    steps: [
      'You need a Revolut Business account with an approved Merchant account: [Revolut Business](https://business.revolut.com/). To try it without real money, use the [sandbox](https://sandbox-business.revolut.com/).',
      'Open Settings, APIs, Merchant API, and generate or copy the secret key. Take the secret key, not the public one. Revolut’s guide: [Merchant API key](https://help.revolut.com/business/help/merchant-accounts/plug-ins-api/what-is-an-api-key-and-where-can-i-find-it/).',
      'Below, choose Sandbox or Live to match the key, paste it, press Save, then “Test the key”.',
      'Press “Turn on Revolut” under [Payments and prices](/admin#firsty-payments). It works only when Revolut and Firsty are both in test or both live. The webhook is set up for you.',
      'Revolut has no product list that other programs can fill. Each payment there names the plan, its price and its number in your price list instead.',
    ],
    fields: [
      { key: 'REVOLUT_MODE', label: 'Account', choices: [{ value: 'test', label: 'Sandbox (no real money)' }, { value: 'live', label: 'Live (payments are real)' }] },
      { key: 'REVOLUT_SECRET_KEY', label: 'Secret key', secret: true, check: (v) => (/^sk_[A-Za-z0-9_-]{10,}$/.test(v) ? '' : 'A Revolut secret key starts with sk_.') },
    ],
  },
  {
    id: 'zoho',
    section: CUSTOMERS,
    title: 'Zoho CRM',
    test: 'Connect and test',
    about: 'Every customer account becomes a contact in Zoho CRM and every payment in the store a deal, within a minute. One way only: nothing is read back. Deleting an account here deletes the contact made for it; a contact you already had stays. Company orders are not sent.',
    steps: [
      'Open the [Zoho API console](https://api-console.zoho.com/) with the account your CRM is in, choose Add Client, Self Client, and copy the client ID and secret below.',
      'In the same Self Client, open Generate Code. Scope: ZohoCRM.modules.contacts.ALL,ZohoCRM.modules.deals.ALL. Choose 10 minutes, write any description, and press Create.',
      'Download the file Zoho offers with the code and press “Connect with Zoho’s file”. Or paste the file’s text or the code below, press Save, and right after that “Connect and test”. The code works once and only for those minutes; the lasting access it gives is kept here.',
      'Deals need stages that exist in your CRM. The two below are Zoho’s own names. If you use pipelines, write the pipeline’s name too.',
      'You are sending customer data to Zoho: accept its [data processing addendum](https://www.zoho.com/gdpr.html) first. The [privacy page](/privacy) names Zoho as soon as the sending is on.',
      'Switch on the sending and press Save. “Connect and test” then says how many contacts and deals are there, and what Zoho refused.',
    ],
    fields: [
      { key: 'ZOHO_SYNC', label: 'Send customers and payments', choices: [{ value: 'off', label: 'No' }, { value: 'on', label: 'Yes' }] },
      { key: 'ZOHO_REGION', label: 'Region', hint: 'Found by itself when you connect with a new code.', choices: Object.entries(ZOHO_REGIONS).map(([value, r]) => ({ value, label: r.label })) },
      { key: 'ZOHO_CLIENT_ID', label: 'Client ID', check: (v) => (/^1000\.[A-Za-z0-9]{10,}$/.test(v) ? '' : 'A Zoho client ID starts with 1000.') },
      { key: 'ZOHO_CLIENT_SECRET', label: 'Client secret', secret: true },
      { key: 'ZOHO_GRANT_CODE', label: 'New grant code', secret: true, hint: 'Only to connect, or to connect again.', check: (v) => (/^1000\.[A-Za-z0-9.]{20,}$/.test(v) ? '' : 'A grant code starts with 1000.') },
      { key: 'ZOHO_CURRENCY', label: 'Currency of your CRM', hint: 'Other currencies are converted with the day’s rate; the exact payment is in the deal’s description.', choices: CURRENCIES.map((c) => ({ value: c, label: c.toUpperCase() })) },
      { key: 'ZOHO_STAGE_WON', label: 'Stage of a paid deal', hint: 'Closed Won when empty.' },
      { key: 'ZOHO_STAGE_LOST', label: 'Stage of a refunded deal', hint: 'Closed Lost when empty.' },
      { key: 'ZOHO_PIPELINE', label: 'Pipeline (optional)' },
    ],
  },
  {
    id: 'privacy',
    section: CUSTOMERS,
    title: 'Company and privacy (GDPR)',
    about: 'The company behind the store, which is also responsible for the customers’ data, as the law wants it named on the [privacy page](/privacy) and the [terms of service](/terms). Customers download and delete their data themselves in their account. IP addresses, unpaid checkouts and old requests are removed by themselves.',
    steps: [
      'Fill in the company’s full legal name, its postal address, its tax number, where it is registered, and an address people can write to about their data.',
      'Set for how many years your country wants payment records kept. After that, names and addresses are removed from them.',
      'Let a lawyer read the [terms of service](/terms) and the [privacy page](/privacy) before you rely on them. They describe what this app does, not everything your company does.',
    ],
    fields: [
      { key: 'LEGAL_NAME', label: 'Legal name of the company' },
      { key: 'LEGAL_ADDRESS', label: 'Postal address' },
      { key: 'LEGAL_NIF', label: 'Tax number (NIF)', hint: 'The 9 digits, without PT. Shown on the privacy page and in the terms.', check: (v) => (isNif(v) ? '' : 'A NIF has 9 digits, without spaces or PT. Check it for a typing mistake.') },
      { key: 'LEGAL_REGISTRATION', label: 'Company registration', hint: 'Shown as you write it, for example: Registered at the Commercial Registry Office of Lisbon under number 123456789, share capital €1,000.', check: (v) => (v.length <= 300 ? '' : 'Keep it under 300 characters.') },
      { key: 'PRIVACY_EMAIL', label: 'Email address for questions about data', hint: 'Shown on the privacy page and in the terms.', check: email },
      { key: 'RECORD_YEARS', label: 'Keep payment records for this many years', hint: '7 when empty.', check: (v) => (/^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= 30 ? '' : 'Enter a whole number from 1 to 30.') },
    ],
  },
  {
    id: 'email',
    section: MESSAGES,
    title: 'Email',
    test: 'Send me a test email',
    about: 'Install emails to customers, invitations and alerts to you are sent through Brevo.',
    steps: [
      'Open [API keys](https://app.brevo.com/settings/keys/api) in Brevo and generate a key. Brevo shows it once. More in [Create and manage your API keys](https://help.brevo.com/hc/en-us/articles/209467485-Create-and-manage-your-API-keys).',
      'Add your sender address and confirm your domain under [Senders](https://app.brevo.com/senders/list), so emails do not land in spam.',
      'If Brevo blocks unknown IP addresses, allow this server’s address there: [Authorized IPs](https://help.brevo.com/hc/en-us/articles/5740111683858-Authorize-and-block-IP-addresses-for-API-and-SMTP-security).',
      'Fill in the fields below, press Save, then “Send me a test email”.',
    ],
    fields: [
      { key: 'BREVO_API_KEY', label: 'Brevo API key', secret: true },
      { key: 'SENDER_EMAIL', label: 'Sender address', hint: 'Has to be a sender Brevo accepts for your domain.', check: email },
      { key: 'SENDER_NAME', label: 'Sender name' },
      { key: 'REPLY_TO_EMAIL', label: 'Replies go to (optional)', hint: 'Your own address when empty.', check: email },
      { key: 'OWNER_EMAIL', label: 'Alerts to you go to', hint: 'Every order, install, activation, payment and the daily report.', check: email },
    ],
  },
  {
    id: 'gemini',
    section: SELL,
    title: 'Google Gemini',
    test: 'Test the key',
    about: 'Nano Banana, Google’s picture maker, draws the pictures at the top of the front page and on the destinations’ pages. You see them all under [Pictures](/admin/pictures). Gemini also translates new texts of the store into all its languages; read and correct them under [Translations](/admin/translations). Google charges your account for each picture and a little for translations; no customer data is sent.',
    steps: [
      'Open [API keys](https://aistudio.google.com/apikey) in Google AI Studio and create a key.',
      'Switch on billing for its project there: Google makes no pictures for free. The cost of one is on its [price page](https://ai.google.dev/gemini-api/docs/pricing). Set a budget alert in Google Cloud if you like.',
      'Paste the key below, press Save, then “Test the key”. The test is free and only shows that Google knows the key; missing billing shows with the first picture.',
      'Without billing: make the pictures in the Gemini app and upload them under [Pictures](/admin/pictures#hero). Set “Front page pictures by themselves” to No.',
      'The front page then gets 10 pictures by itself, and 10 new ones a month before New Year, Valentine’s Day, Easter, summer, Black Friday and Christmas: up to 70 a year. They go into the store by themselves and you get a message. Choose the events, or take a picture off, under [Pictures](/admin/pictures#hero).',
      'For the destinations, choose places there and press “Make”. Those are in the store only once you approve them.',
    ],
    fields: [
      { key: 'GEMINI_API_KEY', label: 'API key', secret: true, check: (v) => (/^[A-Za-z0-9_.-]{30,200}$/.test(v) ? '' : 'That does not look like a Gemini API key.') },
      { key: 'GEMINI_MODEL', label: 'Model', choices: GEMINI_MODELS },
      { key: 'HERO_AUTO', label: 'Front page pictures by themselves', hint: 'With “No” nothing is asked of Google: you upload the pictures under Pictures, and get a message a month before each event.', choices: [{ value: 'on', label: 'Yes' }, { value: 'off', label: 'No' }] },
      { key: 'TRANSLATE_AUTO', label: 'Translate new texts by themselves', choices: [{ value: 'on', label: 'Yes' }, { value: 'off', label: 'No' }] },
    ],
  },
  {
    id: 'google',
    section: SELL,
    title: 'Google Analytics and Tag Manager',
    about: 'Counts visits to the store. Fill in either one, or both. While both are empty, nothing from Google is loaded and visitors are not asked. Once filled in, visitors are asked. Google’s Analytics tag is on the store pages from the start, without cookies until the visitor agrees (Google’s “advanced consent mode”), and gone after a no. Tag Manager is loaded only after a yes.',
    steps: [
      'Analytics: open [Google Analytics](https://analytics.google.com/), Admin, Data streams, and add a Web stream for this site. Copy its measurement ID, which starts with G-.',
      'Tag Manager, if you use it: open [Tag Manager](https://tagmanager.google.com/), make a Web container, and copy its ID, which starts with GTM-. If you add Analytics inside the container, leave the measurement ID here empty, or each visit counts twice.',
      'Press Save, open the [store](/), press “Agree”, and look at Reports, Realtime in Analytics: your visit shows within a minute.',
      'Counted: the store, sign-in and registration, plus new accounts (sign_up) and people who go on to pay (begin_checkout). Never loaded: install pages, payment pages, customers’ accounts and this admin.',
      'Advertising tags in the container stay blocked: visitors agree to counting only.',
    ],
    fields: [
      { key: 'GOOGLE_ANALYTICS_ID', label: 'Analytics measurement ID', hint: 'For example G-ABC1234567.', check: (v) => (/^G-[A-Z0-9]{6,14}$/.test(v) ? '' : 'A measurement ID starts with G- and is in capitals.') },
      { key: 'GOOGLE_TAG_MANAGER_ID', label: 'Tag Manager container ID', hint: 'For example GTM-ABC1234.', check: (v) => (/^GTM-[A-Z0-9]{4,12}$/.test(v) ? '' : 'A container ID starts with GTM- and is in capitals.') },
    ],
  },
  {
    id: 'telegram',
    section: MESSAGES,
    title: 'Telegram alerts',
    test: 'Send a test message',
    about: 'The same alerts, in Telegram. Make a bot with @BotFather and save its token here. Then write any message to the bot, or add it to a group, and press “Find my chat”.',
    steps: [
      'Open [@BotFather](https://t.me/BotFather) in Telegram, send /newbot, and follow it. It answers with a token.',
      'Paste the token below and press Save.',
      'Write any message to your new bot. For a group, add the bot to it and send /start there.',
      'Press “Find my chat”, choose the chat, press Save, then “Send a test message”.',
      'More about bots: [Telegram’s guide](https://core.telegram.org/bots/features).',
    ],
    fields: [
      { key: 'TELEGRAM_BOT_TOKEN', label: 'Bot token', secret: true, check: (v) => (/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(v) ? '' : 'That does not look like a bot token.') },
      { key: 'TELEGRAM_CHAT_ID', label: 'Chat ID', hint: 'Several chats: put a comma between them.', check: (v) => (v.split(',').every((c) => /^(-?\d+|@[A-Za-z0-9_]{3,})$/.test(c.trim())) ? '' : 'A chat ID is a number, or @name for a channel.') },
    ],
  },
  {
    id: 'turnstile',
    section: GUARD,
    title: 'Cloudflare Turnstile',
    test: 'Test the secret key',
    about: 'Keeps bots off the public forms and the admin sign-in. The widget’s hostname list in Cloudflare has to include this address, or the forms’ buttons never switch on.',
    steps: [
      'Open [Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) in Cloudflare and add a widget. Cloudflare’s guide: [Create a widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/).',
      'Add this site’s hostname to the widget, without https://.',
      'Paste the site key and the secret key below, press Save, then “Test the secret key”.',
      'Open the [store](/#gift) and wait until the form’s button switches on. Then turn on the check for the admin sign-in below.',
    ],
    fields: [
      { key: 'TURNSTILE_SITE_KEY', label: 'Site key' },
      { key: 'TURNSTILE_SECRET_KEY', label: 'Secret key', secret: true },
      { key: 'TURNSTILE_SIGNIN', label: 'On the admin sign-in too', hint: 'Turned off by itself when a key above changes, so a wrong key cannot lock you out. Turn it on again once the public form works.', choices: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] },
    ],
  },
  {
    id: 'github',
    section: GUARD,
    title: 'GitHub',
    test: 'Test the connection',
    about: 'Shows which version runs here and what is new on GitHub, and alerts you when a check fails there. Read only. A public repository needs no token.',
    steps: [
      'Fill in the repository as owner/name, the way it stands in its address after github.com/.',
      'A public repository needs no token. For a private one, create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for this repository only, with read access to Contents, Pull requests and Actions.',
      'Press Save, then “Test the connection”. A failed check on GitHub then reaches you by email and Telegram.',
    ],
    fields: [
      { key: 'GITHUB_REPO', label: 'Repository', hint: 'As owner/name.', check: (v) => (/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(v) && !v.includes('..') ? '' : 'Write it as owner/name.') },
      { key: 'GITHUB_TOKEN', label: 'Token (optional)', secret: true, hint: 'A fine-grained token with read access to Contents, Pull requests and Actions.', check: (v) => (/^(gh[a-z]_|github_pat_)[A-Za-z0-9_]{20,}$/.test(v) ? '' : 'A GitHub token starts with github_pat_ or ghp_.') },
      { key: 'GITHUB_ALERTS', label: 'Alert me when a check fails', choices: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] },
    ],
  },
];

export const SETTING_FIELDS: SettingField[] = SETTING_GROUPS.flatMap((g) => g.fields);
