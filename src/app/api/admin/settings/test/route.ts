import { NextResponse } from 'next/server';
import { superOf } from '@/lib/auth';
import { getOverview } from '@/lib/firsty';
import { connectCrm } from '@/lib/crm';
import { connectAccess } from '@/lib/firsty/access';
import { sendTelegram, telegramChats, testEmail } from '@/lib/firsty/notify';
import { testRevolut, testStripe } from '@/lib/firsty/payments';
import { checkGemini } from '@/lib/gemini';
import { githubView } from '@/lib/github';
import { pictureModel } from '@/lib/place-pictures';
import { heroWake } from '@/lib/hero';
import { getSecret } from '@/lib/settings';
import { currentRates } from '@/lib/store-settings';
import { translateWake } from '@/lib/translate';
import { testTurnstile } from '@/lib/turnstile';

/**
 * The "Test" button of each part of Settings, with the settings as saved.
 *   POST { id }  id is the part's id, or 'telegram-chats' to list chats that wrote to the bot
 * Nothing is ordered or charged: accounts are only read, and email and Telegram get one test message.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

const said = (r: { ok: boolean; error: string }, good: string) => {
  if (!r.ok) throw new Error(r.error || 'That did not work.');
  return good;
};

const TESTS: Record<string, () => Promise<string>> = {
  firsty: async () => {
    const o = await getOverview(true);
    return said({ ok: o.connected, error: o.error || 'Firsty is not connected.' }, `Connected to the ${o.mode === 'live' ? 'Live' : 'Test'} account.`);
  },
  esimaccess: connectAccess,
  store: async () => {
    const r = currentRates();
    return said({ ok: !!r, error: 'There are no exchange rates yet: the store shows prices in its own currency only.' }, `Exchange rates of ${r?.day}, from the European Central Bank.`);
  },
  stripe: async () => (await testStripe(), 'Stripe accepts the key.'),
  revolut: async () => (await testRevolut(), 'Revolut accepts the key.'),
  zoho: connectCrm,
  gemini: async () => (await checkGemini(getSecret('GEMINI_API_KEY'), pictureModel()), heroWake(), translateWake(), 'Google knows the key and the model.'),
  email: async () => said(await testEmail(), 'A test email is on its way to you.'),
  telegram: async () => said(await sendTelegram('eSIM: Telegram alerts work.'), 'A test message was sent to Telegram.'),
  turnstile: async () => said(await testTurnstile(), 'Cloudflare knows the secret key. The site key is tried whenever the public form is opened.'),
  github: async () => `Connected to ${(await githubView()).repo}.`,
};

export async function POST(request: Request) {
  if (!superOf(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  const id = String((await request.json().catch(() => ({})))?.id || '');
  try {
    if (id === 'telegram-chats') return NextResponse.json({ ok: true, chats: await telegramChats() }, { headers: NO_STORE });
    if (!Object.hasOwn(TESTS, id)) return NextResponse.json({ ok: false, message: 'Unknown test' }, { status: 400, headers: NO_STORE });
    return NextResponse.json({ ok: true, message: await TESTS[id]() }, { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message : 'That did not work.' }, { status: 424, headers: NO_STORE });
  }
}
