import { NextResponse } from 'next/server';
import { sameOrigin } from '@/lib/auth';
import { getClientIp } from '@/lib/client-ip';
import { CODE_MINUTES, newCode } from '@/lib/customers';
import { E, esc, h1, p, shell } from '@/lib/email-ui';
import { sendCustomerEmail } from '@/lib/firsty/notify';
import { getTranslator, isRtl, LOCALES } from '@/lib/i18n';
import { verifyTurnstileToken } from '@/lib/turnstile';

/**
 * Customer sign-in, first half.
 *   POST { email, locale, turnstileToken }  email a 6-digit code; answers with the id the code must come back with
 * The answer is the same whether or not the address has an account.
 */
export const dynamic = 'force-dynamic';

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer(403, { ok: false, message: 'Bad request.' });
  const body: any = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return answer(400, { ok: false, message: 'Bad request.' });
  const email = String(body.email || '').trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return answer(400, { ok: false, message: 'That email address does not look right.' });
  const checked = await verifyTurnstileToken(String(body.turnstileToken || ''));
  if (!checked.success) return answer(403, { ok: false, message: 'Security verification failed. Please try again.' });

  const made = newCode(email, getClientIp((n) => request.headers.get(n)) || 'unknown');
  if (!made) return answer(429, { ok: false, message: 'Too many attempts. Try again in an hour.' });

  const locale = LOCALES.includes(body.locale) ? body.locale : 'en';
  const t = await getTranslator(locale);
  const html = shell(
    [
      h1(t('Your sign-in code')),
      p(esc(t('Enter this code to sign in to your eSIM account:'))),
      p(`<span dir="ltr" style="font-family:${E.mono};font-size:32px;line-height:44px;font-weight:700;letter-spacing:6px;color:${E.ink};">${made.code}</span>`),
      p(esc(t('It works for {minutes} minutes. If you did not ask for it, ignore this email.').replace('{minutes}', String(CODE_MINUTES)))),
    ].join(''),
    { lang: locale, rtl: isRtl(locale) },
  );
  const sent = await sendCustomerEmail({ to: email, name: '', subject: `${made.code} · ${t('Your sign-in code')}`, html });
  if (!sent.ok) return answer(424, { ok: false, message: 'We could not send the email just now. Please try again later.' });
  return answer(200, { ok: true, id: made.id });
}
