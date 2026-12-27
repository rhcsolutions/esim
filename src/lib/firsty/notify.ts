// How the eSIM code reaches people: alerts to the owner (Telegram and email)
// and emails to customers, both through plain HTTP calls. The credentials are
// settings (see ../settings.ts), edited on /admin/settings.
import { BRAND } from '@/lib/brand';
import { getSecret, publicUrl } from '@/lib/settings';

/** The public address of this app, without a trailing slash. */
export function siteUrl(): string {
  return publicUrl();
}

const TOKEN_RE = /^\d{6,}:[A-Za-z0-9_-]{20,}$/;
const CHAT_RE = /^-?\d+$|^@[A-Za-z0-9_]{3,}$/;
/** One chat, or several separated by commas. */
const chats = () => getSecret('TELEGRAM_CHAT_ID').split(',').map((c) => c.trim()).filter(Boolean);

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function ownerEmail(): string {
  return (getSecret('OWNER_EMAIL') || '').trim();
}

/** Which ways of reaching the owner are set up. */
export function ownerChannels(): { email: boolean; telegram: boolean } {
  return { email: !!getSecret('BREVO_API_KEY') && !!ownerEmail(), telegram: !!getSecret('TELEGRAM_BOT_TOKEN') && !!getSecret('TELEGRAM_CHAT_ID') };
}

async function sendEmail(input: {
  to: { email: string; name?: string }[];
  subject: string;
  html: string;
  attachments?: { name: string; content: Buffer }[];
  replyTo?: string;
}): Promise<{ ok: boolean; error: string }> {
  const apiKey = getSecret('BREVO_API_KEY');
  if (!apiKey) return { ok: false, error: 'Email is not set up: add the Brevo API key in Settings.' };
  const sender = { name: getSecret('SENDER_NAME') || BRAND, email: getSecret('SENDER_EMAIL') || ownerEmail() };
  if (!sender.email) return { ok: false, error: 'Email is not set up: add the sender address in Settings.' };
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'api-key': apiKey },
      body: JSON.stringify({
        sender,
        to: input.to,
        subject: input.subject,
        htmlContent: input.html,
        ...(input.attachments?.length ? { attachment: input.attachments.map((a) => ({ name: a.name, content: a.content.toString('base64') })) } : {}),
        ...(input.replyTo ? { replyTo: { email: input.replyTo } } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      console.error('[email] refused:', res.status, detail);
      return { ok: false, error: detail || `HTTP ${res.status}` };
    }
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'The email service could not be reached.' };
  }
}

/** To every chat. Fine when at least one got it; the error names what went wrong with the others. */
export async function sendTelegram(text: string): Promise<{ ok: boolean; error: string }> {
  const to = chats();
  if (!to.length) return { ok: false, error: 'Telegram is not set up.' };
  // Telegram refuses a message over 4096 characters.
  const sent = await Promise.all(to.map((c) => sendToChat(c, text.length > 4000 ? `${text.slice(0, 4000)}…` : text)));
  return { ok: sent.some((s) => s.ok), error: sent.map((s) => s.error).filter(Boolean).join(' ') };
}

/** Chats that wrote to the bot lately, so the owner can pick theirs instead of looking up a number. */
export async function telegramChats(): Promise<{ id: string; name: string }[]> {
  const token = getSecret('TELEGRAM_BOT_TOKEN').trim();
  if (!TOKEN_RE.test(token)) throw new Error('Save the bot token first.');
  const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const d: any = await res?.json().catch(() => null);
  if (!d?.ok) throw new Error(d?.description ? `Telegram said: ${d.description}` : 'Telegram could not be reached.');
  const found = new Map<string, string>();
  for (const u of d.result || []) {
    const c = (u.message || u.channel_post || u.my_chat_member)?.chat;
    if (c?.id) found.set(String(c.id), String(c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || c.id));
  }
  return [...found].map(([id, name]) => ({ id, name }));
}

async function sendToChat(chatId: string, text: string): Promise<{ ok: boolean; error: string }> {
  const token = getSecret('TELEGRAM_BOT_TOKEN').trim();
  if (!token) return { ok: false, error: 'Telegram is not set up.' };
  if (!TOKEN_RE.test(token) || !CHAT_RE.test(chatId)) return { ok: false, error: 'The Telegram bot token or chat ID does not look right.' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.json())?.description || '';
      } catch {
        /* no body */
      }
      return { ok: false, error: `Telegram ${res.status}${detail ? `: ${detail}` : ''}` };
    }
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Telegram could not be reached.' };
  }
}

/** A test email to the owner, for the button in Settings. */
export async function testEmail(): Promise<{ ok: boolean; error: string }> {
  if (!ownerEmail()) return { ok: false, error: 'Fill in and save your email under Alerts first.' };
  return sendEmail({ to: [{ email: ownerEmail() }], subject: 'eSIM: test message', html: '<p>Email from the eSIM store works.</p>' });
}

/** Tell the owner about something that happened to an eSIM. Never throws. */
export async function alertOwner(subject: string, lines: string[]): Promise<{ delivered: boolean }> {
  try {
    const title = `eSIM: ${subject}`;
    const text = lines.filter(Boolean).join('\n');
    const channels = ownerChannels();
    const [mail, tg] = await Promise.all([
      channels.email
        ? sendEmail({ to: [{ email: ownerEmail() }], subject: title, html: `<pre style="font-family:ui-monospace,monospace;white-space:pre-wrap">${escapeHtml(text)}</pre>` })
        : Promise.resolve({ ok: false, error: '' }),
      channels.telegram ? sendTelegram(`${title}\n\n${text}`) : Promise.resolve({ ok: false, error: '' }),
    ]);
    if (channels.email && !mail.ok) console.error('[alert] email failed:', mail.error);
    if (channels.telegram && !tg.ok) console.error('[alert] telegram failed:', tg.error);
    return { delivered: mail.ok || tg.ok };
  } catch (e) {
    console.error('[alert] failed:', e instanceof Error ? e.message : e);
    return { delivered: false };
  }
}

/** Send an email to a customer. Replies go to the owner. */
export async function sendCustomerEmail(input: {
  to: string;
  name: string;
  subject: string;
  html: string;
  attachments?: { name: string; content: Buffer }[];
}): Promise<{ ok: boolean; error: string }> {
  return sendEmail({
    to: [{ email: input.to, name: input.name || undefined }],
    subject: input.subject,
    html: input.html,
    attachments: input.attachments,
    replyTo: getSecret('REPLY_TO_EMAIL') || ownerEmail() || undefined,
  });
}
