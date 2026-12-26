'use client';

import { useCallback, useEffect, useState } from 'react';
import { FaCheck, FaCopy, FaCreditCard, FaExclamationTriangle, FaExternalLinkAlt, FaSpinner } from 'react-icons/fa';
import PlanPicker, { EMPTY_PICK, type Pick, type PickPlan, type PickVariant } from './PlanPicker';

// Card payment for the public eSIM page: switch it on, keep the price list,
// and see every payment with the eSIM it paid for.

interface Status { configured: boolean; stripeMode: string; firstyMode: string; modesMatch: boolean; receiving: boolean; ready: boolean; endpointUrl: string }
interface Offer { id: string; mode: string; destination: string; esimVariant: string; planName: string; planSummary: string; price: string; active: boolean }
interface Purchase {
  id: string; createdAt: string; status: 'pending' | 'paid' | 'fulfilled' | 'expired' | 'refunded'; name: string; email: string; planName: string; price: string;
  paidAt: string; refundedAt: string; orderId: string; error: string; stripeUrl: string;
}
interface View { status: Status; currencies: string[]; offers: Offer[]; purchases: Purchase[] }

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const Mode = (m: string) => (m === 'live' ? 'Live' : 'Test');
function placeName(code: string): string {
  if (code === 'global') return 'Worldwide';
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

export default function Payments({ variants, staticPlans, onOrdered }: { variants: PickVariant[]; staticPlans: Record<string, PickPlan[]>; onOrdered: () => void }) {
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

  const send = async (key: string, method: 'POST' | 'DELETE', body?: Record<string, unknown>) => {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch('/api/admin/firsty/payments', { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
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

  const enable = async () => {
    const j = await send('enable', 'POST', { action: 'enable' });
    if (j) setMsg({ ok: true, text: 'Card payment is on. Stripe now tells this site about every payment, and plans on the price list are on sale on the public page.' });
  };
  const disable = async () => {
    const j = await send('disable', 'DELETE');
    if (j) setMsg({ ok: true, text: 'Card payment is off. The public page no longer offers plans for sale.' });
  };
  const addOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pick.variant) return setMsg({ ok: false, text: 'Choose the eSIM type.' });
    if (!pick.plan) return setMsg({ ok: false, text: 'Choose a plan.' });
    if (!place) return setMsg({ ok: false, text: 'Choose the destination the public page lists this plan under.' });
    if (!/^\d{1,4}([.,]\d{1,2})?$/.test(price.trim())) return setMsg({ ok: false, text: 'Enter the price as a number, for example 9.90.' });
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
  const offers = view.offers.filter((o) => o.mode === st.firstyMode);
  const open = view.purchases.filter((p) => p.status === 'paid');
  const rest = view.purchases.filter((p) => p.status !== 'paid' && p.status !== 'pending' && p.status !== 'expired');
  const shown = showAll ? rest : rest.slice(0, 5);

  return (
    <div className="card-dark p-4 space-y-3 text-sm" id="firsty-payments">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="heading-md flex items-center gap-2">
          <FaCreditCard aria-hidden="true" /> Card payment: {st.ready ? 'on' : 'off'}
          {open.length > 0 && <span className="rounded bg-red-500/20 px-2 py-0.5 text-xs text-red-200">{open.length} paid without an eSIM</span>}
        </h2>
        {st.configured && <span className="text-text-secondary">Stripe: {Mode(st.stripeMode)}</span>}
      </div>
      <p className="text-text-secondary">Visitors pay on Stripe’s page for a plan from the price list below. When Stripe confirms the payment, the eSIM is ordered and emailed to them. Nothing is ordered before that.</p>

      {msg && <p className={`rounded border p-3 ${msg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-red-500/30 bg-red-500/10 text-red-300'}`} role="status">{msg.text}</p>}

      {!st.configured && (
        <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
          Stripe is not connected. Add the secret key in the <a className="underline text-text-primary" href="/admin/settings#stripe">Stripe section of Settings</a>.
        </p>
      )}
      {st.configured && !st.modesMatch && (
        <p className="rounded border border-red-500/30 bg-red-500/10 p-3 text-red-300 flex gap-2">
          <FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>Stripe is in {Mode(st.stripeMode)} mode and Firsty in {Mode(st.firstyMode)} mode. The page sells only when both are the same, so real money never buys a test eSIM and test money never buys a real one.</span>
        </p>
      )}

      {st.configured && st.modesMatch && (
        <div className="flex flex-wrap gap-2">
          {!st.ready ? (
            <button type="button" className="btn-primary min-h-[44px] flex items-center gap-2" disabled={!!busy} onClick={enable}>
              {busy === 'enable' && <FaSpinner className="animate-spin" aria-hidden="true" />} Turn on card payment
            </button>
          ) : (
            <button type="button" className="btn-secondary min-h-[44px] flex items-center gap-2" disabled={!!busy} onClick={disable}>
              {busy === 'disable' && <FaSpinner className="animate-spin" aria-hidden="true" />} Turn off
            </button>
          )}
        </div>
      )}
      {st.configured && st.modesMatch && !st.ready && (
        <details className="text-text-secondary">
          <summary className="cursor-pointer min-h-[44px] flex items-center underline">If the button is refused by Stripe</summary>
          <p className="mt-1">The Stripe key then lacks the right to add webhook endpoints. In Stripe, open Developers, Webhooks, add an endpoint with this address and the events “checkout.session.*”, “charge.refunded” and “charge.dispute.created”, and paste its signing secret into the Stripe section in Settings.</p>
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
                  {busy === `fulfil:${p.id}` && <FaSpinner className="animate-spin" aria-hidden="true" />} {busy === `fulfil:${p.id}` ? 'Ordering…' : 'Order the eSIM'}
                </button>
                {p.stripeUrl && <a className="btn-secondary min-h-[44px] flex items-center gap-2" href={p.stripeUrl} target="_blank" rel="noreferrer">Refund in Stripe <FaExternalLinkAlt className="text-xs" aria-hidden="true" /></a>}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-text-primary font-medium">Price list</h3>
          {!adding && <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setAdding(true); setMsg(null); setPick(EMPTY_PICK); }}>Add a plan</button>}
        </div>
        <p className="text-text-muted">Firsty’s catalogue has no prices: what a plan costs you is in the rate card of the Firsty partner area. The price here is what the visitor pays.</p>
        {adding && (
          <form onSubmit={addOffer} className="rounded border border-dark-border p-3 space-y-3" noValidate>
            <PlanPicker id="firsty-offer" variants={variants} staticPlans={staticPlans} onChange={setPick} onDestination={setPlace} />
            {!pick.byDestination && pick.variant && (
              <label className="block">
                <span className="text-text-secondary">Listed on the public page under</span>
                <input id="firsty-offer-place" className="input w-full mt-1 min-h-[44px]" value={place} onChange={(e) => setPlace(e.target.value.trim())} maxLength={6} placeholder="Country code, for example FR, or global" autoComplete="off" />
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
                <span>Each sale of this plan orders a real eSIM, charged to our Firsty balance.</span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-primary min-h-[44px] flex items-center gap-2" disabled={!!busy}>{busy === 'offer' && <FaSpinner className="animate-spin" aria-hidden="true" />} Add to the price list</button>
              <button type="button" className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        )}
        {offers.length === 0 && !adding && <p className="text-text-muted">No plan is on the price list yet.</p>}
        {offers.map((o) => (
          <div key={o.id} className="rounded border border-dark-border p-3 flex flex-wrap items-center justify-between gap-2" data-offer={o.id}>
            <div className="min-w-0">
              <div className="text-text-primary">{o.planName} <span className="text-emerald-300 font-medium">{o.price}</span></div>
              <div className="text-text-secondary">{placeName(o.destination)} · {o.planSummary} · {o.esimVariant === 'sandbox' ? 'Sandbox' : 'Real'} · {o.active ? 'on sale' : 'not on sale'}</div>
            </div>
            <button type="button" className="btn-secondary text-xs px-3 py-2 min-h-[44px]" disabled={!!busy} onClick={() => send(`offer:${o.id}`, 'POST', { action: 'offer-active', id: o.id, active: !o.active })}>{o.active ? 'Take off sale' : 'Put on sale'}</button>
          </div>
        ))}
      </div>

      {rest.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-text-primary font-medium">Payments</h3>
          {shown.map((p) => (
            <div key={p.id} className="rounded border border-dark-border p-3" data-purchase={p.id}>
              <div className="text-text-primary">{p.name} <span className="text-text-secondary">· {p.price} · {p.planName}</span></div>
              <div className="text-text-secondary break-all">{p.email} · {when(p.paidAt || p.createdAt)}</div>
              <div className={`text-xs mt-1 ${P_STATUS[p.status]?.cls || ''}`}>
                {P_STATUS[p.status]?.label || p.status}{p.refundedAt && p.status !== 'refunded' ? ' · partly refunded' : ''}
                {p.stripeUrl && <> · <a className="underline" href={p.stripeUrl} target="_blank" rel="noreferrer">in Stripe</a></>}
              </div>
            </div>
          ))}
          {rest.length > 5 && <button type="button" className="underline text-text-secondary min-h-[44px]" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show fewer' : `Show all ${rest.length} payments`}</button>}
        </div>
      )}
    </div>
  );
}
