// The settings the owner edits on /admin/settings: one list for the page and
// for the endpoint that saves them. Secrets are never sent back to the page.
import { CURRENCIES } from './fx';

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
  /** The wording of the button that tries the saved settings. */
  test?: string;
  fields: SettingField[];
}

const email = (v: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'That email address does not look right.');

const number = (min: number, max: number, what: string) => (v: string) => (/^\d{1,4}(\.\d{1,2})?$/.test(v) && Number(v) >= min && Number(v) <= max ? '' : `Enter ${what}, from ${min} to ${max}.`);
const SELL = 'Selling';
const MESSAGES = 'Messages';
const GUARD = 'Protection and development';

export const SETTING_GROUPS: SettingGroup[] = [
  {
    id: 'firsty',
    section: SELL,
    title: 'Firsty',
    test: 'Test the connection',
    about: 'The account eSIMs are ordered from. Create the pair in the Firsty partner area under Integration, API credentials. Test and Live are separate accounts, each with its own pair.',
    fields: [
      { key: 'FIRSTY_MODE', label: 'Account', choices: [{ value: 'test', label: 'Test' }, { value: 'live', label: 'Live (orders are real and paid)' }] },
      { key: 'FIRSTY_CLIENT_ID', label: 'Client ID', check: (v) => (/^[A-Za-z0-9_.-]{2,100}$/.test(v) ? '' : 'That does not look like a client ID.') },
      { key: 'FIRSTY_CLIENT_SECRET', label: 'Client secret', secret: true },
    ],
  },
  {
    id: 'store',
    section: SELL,
    title: 'Store and business offer',
    test: 'Check the exchange rates',
    about: 'Visitors see prices in the currency of their country and can change it. Each price is worked out from the price in your list with the day’s European Central Bank rate. The prices themselves are on the eSIMs page.',
    fields: [
      { key: 'STORE_CURRENCY', label: 'Currency when a visitor’s country has none here', choices: CURRENCIES.map((c) => ({ value: c, label: c.toUpperCase() })) },
      { key: 'FX_MARGIN', label: 'Added to the exchange rate, in percent', hint: 'Covers rate changes and conversion costs. 2 when empty.', check: number(0, 20, 'a percentage') },
      { key: 'BUSINESS_MIN', label: 'Business offer from this many eSIMs', hint: '10 when empty.', check: (v) => (/^\d{1,3}$/.test(v) && Number(v) >= 2 ? '' : 'Enter a whole number from 2 to 999.') },
      { key: 'BUSINESS_DISCOUNT', label: 'Business discount, in percent', hint: 'While empty or 0, the store invites companies to ask for an offer and names no percentage.', check: number(0, 90, 'a percentage') },
    ],
  },
  {
    id: 'stripe',
    section: SELL,
    title: 'Stripe',
    test: 'Test the key',
    about: 'Cards, Apple Pay, Google Pay and the other ways to pay you switch on in Stripe. A restricted key needs “Checkout Sessions: Write”, “Webhook Endpoints: Write” and “Refunds: Write”. The signing secret is filled in when you turn on Stripe on the eSIMs page.',
    fields: [{ key: 'STRIPE_SECRET_KEY', label: 'Secret or restricted key', secret: true, check: (v) => (/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.test(v) ? '' : 'A Stripe key starts with sk_test_, sk_live_, rk_test_ or rk_live_.') }],
  },
  {
    id: 'revolut',
    section: SELL,
    title: 'Revolut Pay',
    test: 'Test the key',
    about: 'Revolut Pay and cards through Revolut Business. The secret key is in Revolut Business under Merchant, API. A sandbox account has its own key. The signing secret is filled in when you turn on Revolut on the eSIMs page.',
    fields: [
      { key: 'REVOLUT_MODE', label: 'Account', choices: [{ value: 'test', label: 'Sandbox (no real money)' }, { value: 'live', label: 'Live (payments are real)' }] },
      { key: 'REVOLUT_SECRET_KEY', label: 'Secret key', secret: true, check: (v) => (/^sk_[A-Za-z0-9_-]{10,}$/.test(v) ? '' : 'A Revolut secret key starts with sk_.') },
    ],
  },
  {
    id: 'email',
    section: MESSAGES,
    title: 'Email',
    test: 'Send me a test email',
    about: 'Install emails to customers, invitations and alerts to you are sent through Brevo.',
    fields: [
      { key: 'BREVO_API_KEY', label: 'Brevo API key', secret: true },
      { key: 'SENDER_EMAIL', label: 'Sender address', hint: 'Has to be a sender Brevo accepts for your domain.', check: email },
      { key: 'SENDER_NAME', label: 'Sender name' },
      { key: 'REPLY_TO_EMAIL', label: 'Replies go to (optional)', hint: 'Your own address when empty.', check: email },
      { key: 'OWNER_EMAIL', label: 'Alerts to you go to', hint: 'Every order, install, activation, payment and the daily report.', check: email },
    ],
  },
  {
    id: 'telegram',
    section: MESSAGES,
    title: 'Telegram alerts',
    test: 'Send a test message',
    about: 'The same alerts, in Telegram. Make a bot with @BotFather and save its token here. Then write any message to the bot, or add it to a group, and press “Find my chat”.',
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
    fields: [
      { key: 'GITHUB_REPO', label: 'Repository', hint: 'As owner/name.', check: (v) => (/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(v) && !v.includes('..') ? '' : 'Write it as owner/name.') },
      { key: 'GITHUB_TOKEN', label: 'Token (optional)', secret: true, hint: 'A fine-grained token with read access to Contents, Pull requests and Actions.', check: (v) => (/^(gh[a-z]_|github_pat_)[A-Za-z0-9_]{20,}$/.test(v) ? '' : 'A GitHub token starts with github_pat_ or ghp_.') },
      { key: 'GITHUB_ALERTS', label: 'Alert me when a check fails', choices: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] },
    ],
  },
];

export const SETTING_FIELDS: SettingField[] = SETTING_GROUPS.flatMap((g) => g.fields);
