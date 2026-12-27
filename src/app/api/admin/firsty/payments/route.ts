import { NextRequest, NextResponse, after } from 'next/server';
import { adminEmail, superOf } from '@/lib/auth';
import { describeError, InputError, publicOrder } from '@/lib/firsty';
import { acceptCancel, cancelsForAdmin, declineCancel, disablePayments, disableRevolut, enablePayments, enableRevolut, fulfilPurchase, makeOffer, money, paymentsStatus, priceCatalogue, pricingJob, productsStatus, purchasesForAdmin, refundPurchase, revolutStatus, switchOffer, syncProductsNow, CURRENCIES } from '@/lib/firsty/payments';
import { dropMarketTargets, marketSummary } from '@/lib/firsty/market';
import { rateCardSummary, saveRateCard, setMultiplier } from '@/lib/firsty/rate-card';
import { listOffers } from '@/lib/firsty/store';

/**
 * Card payment for the public eSIM page, for /admin.
 *   GET    whether Stripe is set up, the price list and the latest payments
 *   POST   { action: 'enable' }                                   register the site with Stripe
 *          { action: 'offer', destination, esimVariant, planReference, price, currency, confirmPaid }
 *          { action: 'offer-active', id, active }                 put a price on or off sale
 *          { action: 'fulfil', id }                               order the eSIM of a payment that has none yet
 *          { action: 'market-off' }                                 forget the prices set from the market: the multiplier counts again
 *          { action: 'rate-card', text, multiplier }              keep what Firsty charges us, and the multiplier
 *          { action: 'price-all', confirmPaid }                   put every plan on the rate card on sale
 *          { action: 'refund', id }                               give the money back
 *          { action: 'sync-products' }                            send the price list to Stripe's product list now
 *          { action: 'cancel-accept' | 'cancel-decline', id }     answer a customer who asked to cancel: end the eSIM and refund, or not
 *   DELETE remove the site's endpoint at Stripe: the page stops selling
 * Every handler here checks the admin session itself.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

const admin = (request: NextRequest) => adminEmail(request);
const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

const view = () => ({
  status: paymentsStatus(),
  revolut: revolutStatus(),
  currencies: CURRENCIES,
  rateCard: rateCardSummary(),
  market: marketSummary(),
  pricing: pricingJob(),
  offers: listOffers().map(({ coverage: _c, planReference: _p, createdBy: _b, ...o }) => ({ ...o, price: money(o.amount, o.currency) })),
  purchases: purchasesForAdmin(100),
  products: productsStatus(),
  cancels: cancelsForAdmin(),
});

export async function GET(request: NextRequest) {
  if (!(await admin(request))) return denied();
  return NextResponse.json(view(), { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const by = await admin(request);
  if (!by) return denied();
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400, headers: NO_STORE });
  }
  // An operator may only order the eSIM of a payment. Prices, refunds and the providers are the super admin's.
  if (body?.action !== 'fulfil' && !superOf(request)) return NextResponse.json({ error: 'Only a super admin can do this.' }, { status: 403, headers: NO_STORE });
  try {
    if (body?.action === 'enable') {
      const r = await (body?.provider === 'revolut' ? enableRevolut() : enablePayments());
      return NextResponse.json({ ...r, ...view() }, { status: r.ok ? 200 : 400, headers: NO_STORE });
    }
    if (body?.action === 'offer') {
      const offer = await makeOffer(body, by);
      return NextResponse.json({ ok: true, offer, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'rate-card') {
      const r = body?.text ? saveRateCard(String(body.text)) : null;
      if (body?.multiplier !== undefined) setMultiplier(body.multiplier);
      return NextResponse.json({ ok: true, saved: r, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'market-off') {
      dropMarketTargets();
      return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'price-all') {
      if (body?.confirmPaid !== true) throw new InputError('Confirm that each sale orders a real eSIM, paid from the Firsty balance.');
      after(() => priceCatalogue(by));
      return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'sync-products') {
      after(syncProductsNow);
      return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'cancel-accept' || body?.action === 'cancel-decline') {
      await (body.action === 'cancel-accept' ? acceptCancel(String(body?.id || ''), by) : declineCancel(String(body?.id || '')));
      return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'refund') {
      await refundPurchase(String(body?.id || ''), by);
      return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'offer-active') {
      switchOffer(String(body?.id || ''), body?.active === true);
      return NextResponse.json({ ok: true, ...view() }, { headers: NO_STORE });
    }
    if (body?.action === 'fulfil') {
      const r = await fulfilPurchase(String(body?.id || ''), by);
      return NextResponse.json({ ok: !!r.order && r.order.status === 'complete', order: r.order ? publicOrder(r.order) : null, emailed: r.emailed, error: r.purchase.error, ...view() }, { headers: NO_STORE });
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400, headers: NO_STORE });
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message, ...view() }, { status: 400, headers: NO_STORE });
    return NextResponse.json({ ...describeError(e), ...view() }, { status: 424, headers: NO_STORE });
  }
}

export async function DELETE(request: NextRequest) {
  if (!superOf(request)) return denied();
  const r = await (request.nextUrl.searchParams.get('provider') === 'revolut' ? disableRevolut() : disablePayments());
  return NextResponse.json({ ...r, ...view() }, { status: r.ok ? 200 : 400, headers: NO_STORE });
}
