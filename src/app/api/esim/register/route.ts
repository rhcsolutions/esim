import { NextResponse, after } from 'next/server';
import { getClientIp } from '@/lib/client-ip';
import { customerOf } from '@/lib/customers';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { contactOwner, redeemGift, requestBusiness, requestEsim } from '@/lib/firsty/register';
import { announceOrder } from '@/lib/firsty/report';
import { startPurchase } from '@/lib/firsty/payments';

/**
 * The public eSIM page posts here.
 *   { kind: 'gift', name, email, code, turnstileToken }                 use a gift code: the eSIM is ordered and emailed
 *   { kind: 'request', name, email, destination, message, turnstileToken }  ask for an eSIM: nothing is ordered until the owner approves
 *   { kind: 'buy', offerId, provider, currency, amount, agreed: true, extend?, turnstileToken }  pay, signed in only: answers with the provider's payment page.
 *                                                                       extend: the eSIM (order id) the plan is added to
 *   { kind: 'business', company, name, email, quantity, message, turnstileToken }       a company asks for an offer
 *   { kind: 'contact', message, name, email, esim?, link?, turnstileToken }  a message to the owner. esim: an order id of the signed-in customer; link: an install page's token
 * Turnstile is required (fail closed). Limits per address are in src/lib/firsty/register.ts.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const NO_STORE = { 'Cache-Control': 'no-store' };
const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: NO_STORE });

export async function POST(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return answer(400, { ok: false, message: 'Bad request.' });
  }
  // Honeypot: a field people never see. Bots that fill it get a plain "thanks".
  if (typeof body?.website === 'string' && body.website.trim() !== '') return answer(200, { ok: true, message: 'Thank you.' });

  const token = typeof body?.turnstileToken === 'string' ? body.turnstileToken : '';
  if (!token) return answer(403, { ok: false, message: 'Security verification required.' });
  const verified = await verifyTurnstileToken(token);
  if (!verified.success) return answer(403, { ok: false, message: 'Security verification failed. Please try again.' });

  const ip = getClientIp((n) => request.headers.get(n));
  try {
    if (body?.kind === 'buy') {
      // Card payment: only the checkout is opened here. The eSIM is ordered when Stripe confirms the payment.
      const { status, ...rest } = await startPurchase(body, ip, customerOf(request));
      return answer(status, rest);
    }
    if (body?.kind === 'contact') {
      const { status, ...rest } = await contactOwner(body, ip, customerOf(request));
      return answer(status, rest);
    }
    if (body?.kind === 'business') {
      const { status, ...rest } = await requestBusiness(body, ip);
      return answer(status, rest);
    }
    const result = body?.kind === 'request' ? await requestEsim(body, ip) : await redeemGift(body, ip);
    const { order, status, ...rest } = result;
    // The owner hears about every order, placed or refused, once the answer has gone back.
    if (order) after(() => announceOrder(order));
    return answer(status, rest);
  } catch (e) {
    console.error('[esim register]', e instanceof Error ? e.message : e);
    return answer(500, { ok: false, message: 'Something went wrong. Please try again, or contact us.' });
  }
}
