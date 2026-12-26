// The settings the owner edits on /admin/settings: one list for the page and
// for the endpoint that saves them. Secrets are never sent back to the page.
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
  title: string;
  about: string;
  fields: SettingField[];
}

const email = (v: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'That email address does not look right.');

export const SETTING_GROUPS: SettingGroup[] = [
  {
    id: 'firsty',
    title: 'Firsty',
    about: 'The account eSIMs are ordered from. Create the pair in the Firsty partner area under Integration, API credentials. Test and Live are separate accounts, each with its own pair.',
    fields: [
      { key: 'FIRSTY_MODE', label: 'Account', choices: [{ value: 'test', label: 'Test' }, { value: 'live', label: 'Live (orders are real and paid)' }] },
      { key: 'FIRSTY_CLIENT_ID', label: 'Client ID', check: (v) => (/^[A-Za-z0-9_.-]{2,100}$/.test(v) ? '' : 'That does not look like a client ID.') },
      { key: 'FIRSTY_CLIENT_SECRET', label: 'Client secret', secret: true },
    ],
  },
  {
    id: 'stripe',
    title: 'Stripe',
    about: 'Card payment on the public page. A restricted key needs “Checkout Sessions: Write” and “Webhook Endpoints: Write”. The signing secret is filled in by “Turn on card payment”.',
    fields: [{ key: 'STRIPE_SECRET_KEY', label: 'Secret or restricted key', secret: true, check: (v) => (/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.test(v) ? '' : 'A Stripe key starts with sk_test_, sk_live_, rk_test_ or rk_live_.') }],
  },
  {
    id: 'email',
    title: 'Email',
    about: 'Install emails to customers and alerts to you are sent through Brevo.',
    fields: [
      { key: 'BREVO_API_KEY', label: 'Brevo API key', secret: true },
      { key: 'SENDER_EMAIL', label: 'Sender address', hint: 'Has to be a sender Brevo accepts for your domain.', check: email },
      { key: 'SENDER_NAME', label: 'Sender name' },
      { key: 'REPLY_TO_EMAIL', label: 'Replies go to', check: email },
    ],
  },
  {
    id: 'alerts',
    title: 'Alerts to you',
    about: 'Every order, install, activation, payment and the daily report go to this address and, when filled in, to this Telegram chat.',
    fields: [
      { key: 'OWNER_EMAIL', label: 'Your email', check: email },
      { key: 'TELEGRAM_BOT_TOKEN', label: 'Telegram bot token', secret: true, check: (v) => (/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(v) ? '' : 'That does not look like a bot token.') },
      { key: 'TELEGRAM_CHAT_ID', label: 'Telegram chat ID', check: (v) => (/^-?\d+$|^@[A-Za-z0-9_]{3,}$/.test(v) ? '' : 'A chat ID is a number, or @name for a channel.') },
    ],
  },
  {
    id: 'turnstile',
    title: 'Form protection',
    about: 'Cloudflare Turnstile keeps bots off the public form. The widget’s hostname list in Cloudflare has to include this address, or the form’s button never switches on.',
    fields: [
      { key: 'TURNSTILE_SITE_KEY', label: 'Site key' },
      { key: 'TURNSTILE_SECRET_KEY', label: 'Secret key', secret: true },
    ],
  },
];

export const SETTING_FIELDS: SettingField[] = SETTING_GROUPS.flatMap((g) => g.fields);
