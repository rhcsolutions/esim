'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { COUNTRY_CODES as COUNTRIES, REGIONS } from '@/lib/firsty/countries';
import { FaCheck, FaCopy, FaCreditCard, FaExclamationTriangle, FaExternalLinkAlt, FaSpinner } from 'react-icons/fa';
import PlanPicker, { EMPTY_PICK, type Pick, type PickPlan, type PickVariant } from './PlanPicker';

// Selling in the store: switch Stripe and Revolut on, price the catalogue, keep
// the price list, and see every payment with the eSIM it paid for.

interface Status { configured: boolean; stripeMode: string; firstyMode: string; modesMatch: boolean; receiving: boolean; ready: boolean; endpointUrl: string }
type Way = Omit<Status, 'stripeMode'>;
interface Pricing { running: boolean; done: number; total: number; added: number; changed: number; missing: string[]; error: string }
interface Offer { id: string; mode: string; destination: string; esimVariant: string; planName: string; planSummary: string; price: string; active: boolean }
interface Purchase {
  id: string; createdAt: string; status: 'pending' | 'paid' | 'fulfilled' | 'expired' | 'refunded'; name: string; email: string; planName: string; price: string;
  provider: 'stripe' | 'revolut' | 'account'; batchId: string; paidAt: string; refundedAt: string; orderId: string; error: string; stripeUrl: string; extendsOrder: string;
}
interface Cancel { id: string; name: string; email: string; askedAt: string; plan: string; price: string; installed: boolean }
interface View { status: Status; revolut: Way & { revolutMode: string }; rateCard: { countries: number; multiplier: number }; market: { plans: number; day: string }; pricing: Pricing | null; currencies: string[]; offers: Offer[]; purchases: Purchase[]; products: { total: number; done: number; running: boolean; error: string }; cancels: Cancel[] }

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const Mode = (m: string) => (m === 'live' ? 'Live' : 'Test');
function placeName(code: string): string {
  if (code === 'global') return 'Worldwide';
  if (REGIONS[code]) return REGIONS[code];
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

const P_STATUS: Record<Purchase['status'], { label: string; cls: string }> = {
  pending: { label: 'Checkout opened, not paid', cls: 'text-text-muted' },
  paid: { label: 'Paid, eSIM not ordered yet', cls: 'text-red-300' },
  fulfilled: { label: 'Paid, eSIM ordered', cls: 'text-emerald-300' },
  expired: { label: 'Not paid', cls: 'text-text-muted' },
  refunded: { label: 'Refunded', cls: 'text-amber-300' },
};

const PROVIDER = { stripe: 'Stripe', revolut: 'Revolut', account: 'On account' };

export default function Payments({ isSuper, variants, staticPlans, onOrdered }: { isSuper: boolean; variants: PickVariant[]; staticPlans: Record<string, PickPlan[]>; onOrdered: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<Pick>(EMPTY_PICK);
  const [place, setPlace] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('eur');
  const [paid, setPaid] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [find, setFind] = useState('');
  const [card, setCard] = useState('');
  const [times, setTimes] = useState('');
  const [allPaid, setAllPaid] = useState(false);
  const [asking, setAsking] = useState(''); // the payment whose refund is being confirmed

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/firsty/payments', { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(res.status === 401 ? 'Your session has ended. Sign in again.' : 'The payments could not be read.');
      setView(await res.json());
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'The payments could not be read.' });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // The catalogue is priced in the background: follow it.
  const pricingNow = !!view?.pricing?.running || !!view?.products.running;
  useEffect(() => {
    if (!pricingNow) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [pricingNow, load]);

  const listed = useMemo(() => {
    const want = find.trim().toLowerCase();
    const mine = (view?.offers || []).filter((o) => o.mode === view?.status.firstyMode).map((o) => ({ ...o, place: placeName(o.destination) }));
    return want ? mine.filter((o) => `${o.place} ${o.destination} ${o.planName}`.toLowerCase().includes(want)) : mine;
  }, [view, find]);

  const send = async (key: string, method: 'POST' | 'DELETE', body?: Record<string, unknown>, query = '') => {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/firsty/payments${query}`, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const j = await res.json().catch(() => ({}));
      if (j?.status && j?.offers) setView(j);
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      return j;
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'That did not work.' });
      return null;
    } finally {
      setBusy('');
    }
  };

  const enable = async (provider: 'stripe' | 'revolut') => {
    const j = await send(`enable:${provider}`, 'POST', { action: 'enable', provider });
    if (j) setMsg({ ok: true, text: `${PROVIDER[provider]} is on. It now tells this site about every payment, and the plans on the price list are on sale in the store.` });
  };
  const disable = async (provider: 'stripe' | 'revolut') => {
    const j = await send(`disable:${provider}`, 'DELETE', undefined, `?provider=${provider}`);
    if (j) setMsg({ ok: true, text: `${PROVIDER[provider]} is off. The store no longer offers it.` });
  };
  const saveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const j = await send('card', 'POST', { action: 'rate-card', ...(card.trim() ? { text: card } : {}), ...(times.trim() ? { multiplier: times } : {}) });
    if (!j) return;
    setCard(''); setTimes('');
    setMsg({ ok: !j.saved?.unknown.length, text: `Saved: ${j.rateCard.countries} countries, prices are the cost times ${j.rateCard.multiplier || 'a number you still have to set'}.${j.saved?.unknown.length ? ` These names were not recognised and are left out: ${j.saved.unknown.join(', ')}.` : ''}` });
  };
  const priceAll = async () => {
    const j = await send('price-all', 'POST', { action: 'price-all', confirmPaid: allPaid });
    if (j) { setAllPaid(false); setTimeout(load, 800); }
  };
  const refund = async (p: Purchase) => {
    const j = await send(`refund:${p.id}`, 'POST', { action: 'refund', id: p.id });
    setAsking('');
    if (j) setMsg({ ok: true, text: `Refunded ${p.price} to ${p.name}. A refund does not cancel an eSIM that was already ordered.` });
  };
  const decide = async (c: Cancel, accept: boolean) => {
    const j = await send(`cancel:${c.id}`, 'POST', { action: accept ? 'cancel-accept' : 'cancel-decline', id: c.id });
    setAsking('');
    if (j) setMsg({ ok: true, text: accept ? `Cancelled: the eSIM of ${c.name} is ended and ${c.price} is refunded.` : `Declined. ${c.name} was told by email.` });
  };
  const addOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pick.variant) return setMsg({ ok: false, text: 'Choose the eSIM type.' });
    if (!pick.plan) return setMsg({ ok: false, text: 'Choose a plan.' });
    if (!place) return setMsg({ ok: false, text: 'Choose the destination the public page lists this plan under.' });
    if (!/^\d{1,5}([.,]\d{1,2})?$/.test(price.trim())) return setMsg({ ok: false, text: 'Enter the price as a number, for example 9.90.' });
    if (pick.paid && !paid) return setMsg({ ok: false, text: 'Tick the box to confirm that each sale orders a real, paid eSIM.' });
    const j = await send('offer', 'POST', { action: 'offer', destination: place, esimVariant: pick.variant, planReference: pick.plan, price, currency, confirmPaid: paid });
    if (j) {
      setMsg({ ok: true, text: `${j.offer.planName} is on the price list at ${j.offers.find((o: Offer) => o.id === j.offer.id)?.price || price}.` });
      setAdding(false); setPrice(''); setPaid(false);
    }
  };
  const fulfil = async (p: Purchase) => {
    const j = await send(`fulfil:${p.id}`, 'POST', { action: 'fulfil', id: p.id });
    if (!j) return;
    if (j.ok) setMsg(j.emailed ? { ok: true, text: `Ordered. The eSIM was emailed to ${p.email}.` } : { ok: false, text: `Ordered, but the email to ${p.email} could not be sent. Open Install details on the order below and send it from there.` });
    else setMsg({ ok: false, text: `The eSIM for ${p.name} is still not ordered: ${j.error || 'no answer yet'}` });
    onOrdered();
  };

  if (!view) return null;
  const st = view.status;
  const rv = view.revolut;
  const offers = listed;
  const total = view.offers.filter((o) => o.mode === st.firstyMode);
  const selling = st.ready || rv.ready;
  const job = view.pricing;
  const open = view.purchases.filter((p) => p.status === 'paid');
  const rest = view.purchases.filter((p) => p.status !== 'paid' && p.status !== 'pending' && p.status !== 'expired');
  const shown = showAll ? rest : rest.slice(0, 5);

  // Asked in place, so money never moves on one press.
  const refundButton = (p: Purchase) =>
    !isSuper || (p.status !== 'paid' && !(p.status === 'fulfilled' && p.orderId)) ? null : asking === p.id ? (
      <span className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-danger min-h-[44px]" disabled={!!busy} onClick={() => refund(p)}>{busy === `refund:${p.id}` ? 'Refunding…' : `Refund ${p.price} now`}</button>
        <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => setAsking('')}>Cancel</button>
      </span>
    ) : (
      <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => setAsking(p.id)}>Refund…</button>
    );

  const way = (id: 'stripe' | 'revolut', w: Way, mode: string, what: string) => (
    <div className="rounded border border-dark-border p-3 space-y-2" data-way={id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-text-primary">{PROVIDER[id]}: <span className={w.ready ? 'text-emerald-300' : 'text-text-muted'}>{w.ready ? 'on' : 'off'}</span></h3>
        {w.configured && <span className="text-text-muted">{Mode(mode)}</span>}
      </div>
      <p className="text-text-secondary">{what}</p>
      {!w.configured && <p className="text-amber-200">Not connected. {isSuper ? <>Add its key in <a className="underline text-text-primary" href={`/admin/settings#${id}`}>Settings</a>.</> : 'A super admin adds its key in Settings.'}</p>}
      {w.configured && !w.modesMatch && (
        <p className="flex gap-2 text-red-300"><FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden="true" /> <span>{PROVIDER[id]} is in {Mode(mode)} mode and Firsty in {Mode(w.firstyMode)} mode. It works only when both are the same, so real money never buys a test eSIM and test money never buys a real one.</span></p>
      )}
      {isSuper && w.configured && w.modesMatch && !w.ready && (
        <button type="button" className="btn-primary min-h-[44px]" disabled={!!busy} onClick={() => enable(id)}>{busy === `enable:${id}` && <FaSpinner className="animate-spin" aria-hidden="true" />} Turn on {PROVIDER[id]}</button>
      )}
      {isSuper && w.receiving && (
        <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => disable(id)}>{busy === `disable:${id}` && <FaSpinner className="animate-spin" aria-hidden="true" />} Turn off</button>
      )}
    </div>
  );

  return (
    <div className="card-dark p-4 space-y-4 text-sm" id="firsty-payments">
      <h2 className="heading-md flex flex-wrap items-center gap-2">
        <FaCreditCard aria-hidden="true" /> Payments and prices
        {open.length > 0 && <span className="rounded bg-red-500/20 px-2 py-0.5 text-xs text-red-200">{open.length} paid without an eSIM</span>}
      </h2>
      <p className="text-text-secondary">
        {selling ? `The store is open: ${total.filter((o) => o.active).length} plans are on sale.` : 'The store shows its prices but cannot take payments: visitors can send a request instead. Turn on Stripe or Revolut to sell.'} When a payment is confirmed, the eSIM is ordered and emailed to the customer. Nothing is ordered before that.
      </p>

      {msg && <p className={`rounded border p-3 ${msg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-red-500/30 bg-red-500/10 text-red-300'}`} role="status">{msg.text}</p>}

      <div className="grid gap-3 md:grid-cols-2">
        {way('stripe', st, st.stripeMode, 'Cards, Apple Pay, Google Pay and whatever else is switched on in Stripe.')}
        {way('revolut', rv, rv.revolutMode, 'Revolut Pay and cards, on Revolut’s own payment page.')}
      </div>
      {isSuper && st.configured && st.modesMatch && !st.ready && (
        <details className="text-text-secondary">
          <summary className="cursor-pointer min-h-[44px] flex items-center underline">If Stripe refuses</summary>
          <p className="mt-1">The Stripe key then lacks the right to add webhook endpoints. In Stripe, edit the restricted key, give it “Webhook Endpoints: Write”, and press the button again. The address it registers is:</p>
          <p className="mt-2 flex flex-wrap items-center gap-2">
            <span className="break-all rounded border border-dark-border bg-black/20 px-2 py-1 text-text-primary">{st.endpointUrl}</span>
            <button type="button" className="btn-secondary text-xs px-3 py-2 min-h-[44px] flex items-center gap-1" onClick={async () => { try { await navigator.clipboard.writeText(st.endpointUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* shown on screen */ } }}>
              {copied ? <FaCheck aria-hidden="true" /> : <FaCopy aria-hidden="true" />} {copied ? 'Copied' : 'Copy'}
            </button>
          </p>
        </details>
      )}

      {open.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-text-primary font-medium">Paid, but no eSIM yet</h3>
          {open.map((p) => (
            <div key={p.id} className="rounded border border-red-500/30 bg-red-500/10 p-3 space-y-2" data-purchase={p.id}>
              <div className="text-text-primary font-medium">{p.name} <span className="font-normal text-text-secondary">· {p.price}</span></div>
              <div className="text-text-secondary break-all">{p.email} · {p.planName} · paid {when(p.paidAt)}</div>
              {p.error && <div className="text-red-300">{p.error}</div>}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary min-h-[44px] flex items-center gap-2" disabled={!!busy} onClick={() => fulfil(p)}>
                  {busy === `fulfil:${p.id}` && <FaSpinner className="animate-spin" aria-hidden="true" />} {busy === `fulfil:${p.id}` ? 'Ordering…' : p.extendsOrder ? 'Add the plan' : 'Order the eSIM'}
                </button>
                {refundButton(p)}
                {p.stripeUrl && <a className="btn-secondary min-h-[44px] flex items-center gap-2" href={p.stripeUrl} target="_blank" rel="noreferrer">Open in Stripe <FaExternalLinkAlt className="text-xs" aria-hidden="true" /></a>}
              </div>
            </div>
          ))}
        </div>
      )}

      {view.cancels.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-text-primary font-medium">Customers who want to cancel</h3>
          {view.cancels.map((c) => (
            <div key={c.id} className="rounded border border-amber-500/30 bg-amber-500/10 p-3 space-y-2" data-cancel={c.id}>
              <div className="text-text-primary font-medium">{c.name} <span className="font-normal text-text-secondary">· {c.price}</span></div>
              <div className="text-text-secondary break-all">{c.email} · {c.plan} · asked {when(c.askedAt)}</div>
              <p className="text-text-secondary">{c.installed ? 'It has been installed on a phone since they asked, so it cannot be cancelled.' : 'Cancelling ends the eSIM at its supplier for good, then refunds the customer. eSIM Access gives its price back to you; Firsty does not say it does.'}</p>
              {isSuper && (
                <div className="flex flex-wrap gap-2">
                  {!c.installed && (asking === c.id ? (
                    <button type="button" className="btn-danger min-h-[44px]" disabled={!!busy} onClick={() => decide(c, true)}>{busy === `cancel:${c.id}` ? 'Cancelling…' : `End the eSIM and refund ${c.price} now`}</button>
                  ) : (
                    <button type="button" className="btn-primary min-h-[44px]" disabled={!!busy} onClick={() => setAsking(c.id)}>Cancel and refund…</button>
                  ))}
                  <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => decide(c, false)}>Decline</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {isSuper && view.products.total > 0 && (
        <div className="rounded border border-dark-border p-3 flex flex-wrap items-center justify-between gap-2" id="stripe-products">
          <div className="min-w-0">
            <div className="text-text-primary">Products in Stripe: {view.products.done} of {view.products.total} plans up to date</div>
            {view.products.error
              ? <p className="text-red-300">{view.products.error} A restricted key needs “Products: Write” and “Prices: Write”.</p>
              : <p className="text-text-muted">Kept in step with the price list by itself. Revolut has no product list: each payment there names its plan.</p>}
          </div>
          {view.products.done < view.products.total && <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy || view.products.running} onClick={async () => { if (await send('products', 'POST', { action: 'sync-products' })) setTimeout(load, 800); }}>{view.products.running && <FaSpinner className="animate-spin" aria-hidden="true" />} {view.products.running ? 'Syncing…' : 'Sync now'}</button>}
        </div>
      )}

      {isSuper && (
        <details className="rounded border border-dark-border p-3" open={!view.rateCard.countries || !!job?.running}>
          <summary className="cursor-pointer font-medium text-text-primary">Prices from the rate card: {view.rateCard.countries ? `${view.rateCard.countries} countries, cost × ${view.rateCard.multiplier || '?'}` : 'not set up'}</summary>
          <form className="mt-3 space-y-3" onSubmit={saveCard}>
            <p className="text-text-secondary">Firsty has no list of its prices for programs to read. Copy the “Bundled” table from its partner area, with the first line (Country, 1 GB, 2 GB…), and paste it here. It stays in this app’s database and is never shown in the store.</p>
            <label className="block"><span className="text-text-secondary">New rate card{view.rateCard.countries ? ' (empty: keep the stored one)' : ''}</span>
              <textarea id="rate-card" className="input mt-1" rows={4} value={card} onChange={(e) => setCard(e.target.value)} spellCheck={false} />
            </label>
            <label className="block max-w-xs"><span className="text-text-secondary">Price = cost ×</span>
              <input id="rate-times" className="input mt-1 min-h-[44px]" inputMode="decimal" value={times} onChange={(e) => setTimes(e.target.value)} placeholder={String(view.rateCard.multiplier || 'For example 3')} autoComplete="off" />
            </label>
            <button type="submit" className="btn-secondary min-h-[44px]" disabled={!!busy || (!card.trim() && !times.trim())}>{busy === 'card' ? 'Saving…' : 'Save'}</button>
          </form>
          {view.market.plans > 0 && (
            <div className="mt-4 space-y-2 border-t border-dark-border pt-3">
              <p className="text-text-secondary">{view.market.plans} plans have a price set from what other stores ask ({view.market.day}). For them the multiplier does not count.</p>
              <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy || !!job?.running} onClick={async () => { const j = await send('market-off', 'POST', { action: 'market-off' }); if (j) setMsg({ ok: true, text: 'From the next “Price all plans” on, every price is the cost times the multiplier again.' }); }}>Use the multiplier for all plans</button>
            </div>
          )}
          {view.rateCard.countries > 0 && view.rateCard.multiplier > 0 && (
            <div className="mt-4 space-y-2 border-t border-dark-border pt-3">
              <p className="text-text-secondary">Put every one-time country plan on the rate card on the price list. Plans already there get the new price; plans you took off sale stay off sale.</p>
              <label className="flex items-start gap-3 text-text-primary"><input id="price-all-paid" type="checkbox" className="mt-1" checked={allPaid} onChange={(e) => setAllPaid(e.target.checked)} /><span>Each sale orders a real eSIM, charged to our Firsty balance.</span></label>
              <button type="button" className="btn-primary min-h-[44px]" disabled={!!busy || !allPaid || !!job?.running} onClick={priceAll}>{job?.running && <FaSpinner className="animate-spin" aria-hidden="true" />} {job?.running ? `Pricing: ${job.done} of ${job.total} countries` : 'Price all plans'}</button>
              {job && !job.running && <p role="status" className={job.error ? 'text-red-300' : 'text-emerald-300'}>{job.error ? `Stopped: ${job.error}` : `Done: ${job.added} plans added, ${job.changed} prices changed.`}{job.missing.length > 0 && <span className="text-text-muted"> Firsty has no matching plan for: {job.missing.map(placeName).join(', ')}.</span>}</p>}
            </div>
          )}
        </details>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-text-primary font-medium">Price list ({total.length})</h3>
          {isSuper && !adding && <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setAdding(true); setMsg(null); setPick(EMPTY_PICK); }}>Add a plan</button>}
        </div>
        <p className="text-text-muted">What the customer pays. The store converts it to the visitor’s currency.</p>
        {total.length > 12 && <label className="block"><span className="sr-only">Find a plan</span><input id="price-find" type="search" className="input min-h-[44px]" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a country or a plan" /></label>}
        {adding && (
          <form onSubmit={addOffer} className="rounded border border-dark-border p-3 space-y-3" noValidate>
            <PlanPicker id="firsty-offer" variants={variants} staticPlans={staticPlans} onChange={setPick} onDestination={setPlace} />
            {pick.variant && (
              <label className="block">
                <span className="text-text-secondary">Listed in the store under</span>
                <select id="firsty-offer-place" className="input w-full mt-1 min-h-[44px]" value={place} onChange={(e) => setPlace(e.target.value)}>
                  <option value="">Choose</option>
                  {place && place !== 'global' && !REGIONS[place] && <option value={place}>{placeName(place)}</option>}
                  <option value="global">Worldwide</option>
                  {Object.entries(REGIONS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                  {COUNTRIES.filter((c) => c !== place).map((c) => <option key={c} value={c}>{placeName(c)}</option>)}
                </select>
              </label>
            )}
            <div className="grid gap-3 grid-cols-2">
              <label className="block">
                <span className="text-text-secondary">Price</span>
                <input id="firsty-offer-price" className="input w-full mt-1 min-h-[44px]" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="9.90" autoComplete="off" />
              </label>
              <label className="block">
                <span className="text-text-secondary">Currency</span>
                <select id="firsty-offer-currency" className="input w-full mt-1 min-h-[44px]" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {view.currencies.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
                </select>
              </label>
            </div>
            {pick.sandbox && <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 flex gap-2"><FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden="true" /> This is a sandbox eSIM. It cannot be installed on a phone, so its plan gives no real data.</p>}
            {pick.paid && (
              <label className="flex items-start gap-3 rounded border border-red-500/30 bg-red-500/10 p-3 text-text-primary">
                <input id="firsty-offer-paid" type="checkbox" className="mt-1" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
                <span>Each sale of this plan orders a real eSIM, charged to our balance at the supplier.</span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-primary min-h-[44px] flex items-center gap-2" disabled={!!busy}>{busy === 'offer' && <FaSpinner className="animate-spin" aria-hidden="true" />} Add to the price list</button>
              <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        )}
        {offers.length === 0 && !adding && <p className="text-text-muted">{find ? 'No plan matches.' : 'No plan is on the price list yet.'}</p>}
        {offers.slice(0, 12).map((o) => (
          <div key={o.id} className="rounded border border-dark-border p-3 flex flex-wrap items-center justify-between gap-2" data-offer={o.id}>
            <div className="min-w-0">
              <div className="text-text-primary">{o.planName} <span className="text-emerald-300 font-medium">{o.price}</span></div>
              <div className="text-text-secondary">{o.place} · {o.planSummary} · {o.esimVariant === 'sandbox' ? 'Sandbox' : 'Real'} · {o.active ? 'on sale' : 'not on sale'}</div>
            </div>
            {isSuper && <button type="button" className="btn-secondary text-xs px-3 py-2 min-h-[44px]" disabled={!!busy} onClick={() => send(`offer:${o.id}`, 'POST', { action: 'offer-active', id: o.id, active: !o.active })}>{o.active ? 'Take off sale' : 'Put on sale'}</button>}
          </div>
        ))}
        {offers.length > 12 && <p className="text-text-muted">12 of {offers.length} are shown. Type a country to find the others.</p>}
      </div>

      {rest.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-text-primary font-medium">Payments</h3>
          {shown.map((p) => (
            <div key={p.id} className="rounded border border-dark-border p-3" data-purchase={p.id}>
              <div className="text-text-primary">{p.name} <span className="text-text-secondary">· {p.price} · {p.planName}</span></div>
              <div className="text-text-secondary break-all">{p.email} · {when(p.paidAt || p.createdAt)}{p.extendsOrder && ' · added to an eSIM they had'}</div>
              <div className={`text-xs mt-1 ${P_STATUS[p.status]?.cls || ''}`}>
                {P_STATUS[p.status]?.label || p.status}{p.refundedAt && p.status !== 'refunded' ? ' · partly refunded' : ''}
                {p.stripeUrl && <> · <a className="underline" href={p.stripeUrl} target="_blank" rel="noreferrer">in Stripe</a></>}
                {` · ${PROVIDER[p.provider]}${p.batchId ? ', company order' : ''}`}
              </div>
              {refundButton(p) && <div className="mt-2">{refundButton(p)}</div>}
            </div>
          ))}
          {rest.length > 5 && <button type="button" className="underline text-text-secondary min-h-[44px]" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show fewer' : `Show all ${rest.length} payments`}</button>}
        </div>
      )}
    </div>
  );
}
