'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FaSpinner } from 'react-icons/fa';
import { businessPrice } from '@/lib/fx';
import { REGIONS } from '@/lib/firsty/countries';
import { money } from '@/lib/firsty/money';
import { isPaymentPage, parseWorkers } from '@/lib/checkout-url';

// A company's telecom manager: one plan for many workers, one payment, and
// every worker's eSIM with its install link.

interface Offer { id: string; destination: string; name: string; summary: string; megabytes: number; days: number; amount: number; currency: string }
interface Worker { id: string; name: string; email: string; state: string; installToken: string; installedAt: string; emailedAt: string }
interface Batch { id: string; createdAt: string; provider: string; status: string; planName: string; quantity: number; price: string; settledAt: string; workers: Worker[] }
interface View { company: { name: string; currency: string }; offers: Offer[]; ways: ('stripe' | 'revolut' | 'account')[]; business: { from: number; discount: number }; credit: number; owed: number; orders: Batch[] }

const WAY = { stripe: 'Card (Stripe)', revolut: 'Revolut Pay', account: 'On account, by invoice' };
const STATE: Record<string, { label: string; cls: string }> = {
  ready: { label: 'Ready', cls: 'text-emerald-300' }, preparing: { label: 'Being prepared', cls: 'text-amber-200' }, problem: { label: 'Delayed: we are looking at it', cls: 'text-red-300' },
  unpaid: { label: 'Waiting for the payment', cls: 'text-amber-200' }, expired: { label: 'Not paid', cls: 'text-text-muted' }, refunded: { label: 'Refunded', cls: 'text-text-muted' },
};
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const placeName = (c: string) => (c === 'global' ? 'Worldwide' : REGIONS[c] || names.of(c) || c);
const size = (o: Offer) => (o.megabytes >= 1000 ? `${o.megabytes / 1000} GB` : o.megabytes ? `${o.megabytes} MB` : o.name);

export default function CompanyShop({ paid }: { paid: boolean }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(paid ? { ok: true, text: 'Thank you. As soon as the payment is confirmed, each worker gets their eSIM by email. This list updates by itself.' } : null);
  const [place, setPlace] = useState('');
  const [offerId, setOfferId] = useState('');
  const [workers, setWorkers] = useState('');
  const [way, setWay] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/company', { cache: 'no-store' }).catch(() => null);
    if (res?.status === 401) { window.location.href = '/admin/login'; return; }
    if (!res?.ok) { setError('Your company’s page could not be read. Reload it.'); return; }
    setError('');
    setView(await res.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  // While eSIMs are on their way, look again every few seconds.
  const moving = !!view?.orders.some((b) => b.workers.some((w) => w.state === 'preparing' || (paid && w.state === 'unpaid')));
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [moving, load]);

  const places = useMemo(() => [...new Set((view?.offers || []).map((o) => o.destination))].map((c) => ({ code: c, name: placeName(c) })).sort((a, b) => a.name.localeCompare(b.name)), [view]);
  if (!view) return <p className="text-sm text-text-secondary">{error || 'Reading your company’s page…'}</p>;

  const list = parseWorkers(workers);
  const bad = list.filter((w) => !w.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(w.email));
  const offer = view.offers.find((o) => o.id === offerId);
  const { from, discount } = view.business;
  const unit = offer ? businessPrice(offer.amount, list.length, from, discount) : 0;
  const total = unit * list.length;
  const cash = (n: number) => money(n, view.company.currency);
  const pay = view.ways.find((w) => w === way) || view.ways[0] || '';

  const buy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offer || !list.length || bad.length || !pay) return;
    if (pay === 'account' && !window.confirm(`Order ${list.length} eSIMs for ${cash(total)} on account? They are ordered at once.`)) return;
    setBusy('buy');
    setNote(null);
    const res = await fetch('/api/admin/company', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'buy', offerId, provider: pay, amount: total, workers: list }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) || {};
    if (res?.ok && isPaymentPage(j.checkoutUrl)) { window.location.assign(j.checkoutUrl); return; }
    if (res?.ok) { setNote({ ok: true, text: 'Ordered. Each worker gets their eSIM by email in the next minutes.' }); setWorkers(''); }
    else setNote({ ok: false, text: j.error || 'No answer from the server. Look at your orders below before trying again.' });
    await load();
    setBusy('');
  };

  const mail = async (w: Worker) => {
    setBusy(w.id);
    const res = await fetch('/api/admin/company', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'email', id: w.id }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) || {};
    setNote({ ok: !!res?.ok, text: j.message || j.error || 'The email could not be sent.' });
    setBusy('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="heading-xl">{view.company.name}</h1>
        <p className="text-sm text-text-secondary">Buy travel eSIMs for your workers. Each one gets their own eSIM by email, with everything needed to install it.</p>
      </div>
      {note && <p role="status" className={`rounded border p-3 text-sm ${note.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-red-500/30 bg-red-500/10 text-red-300'}`}>{note.text}</p>}

      <section className="card-dark space-y-4" id="order">
        <h2 className="heading-md">Order eSIMs</h2>
        <p className="text-sm text-text-secondary">
          {discount > 0 ? `From ${from} eSIMs in one order, each costs ${discount}% less.` : `Need ${from} eSIMs or more? Write to us for a business offer.`}
          {view.credit > 0 && ` On account: ${cash(view.owed)} of ${cash(view.credit)} used.`}
        </p>
        {!view.offers.length || !view.ways.length ? <p className="text-sm text-amber-200">Ordering is not open right now. Please contact us.</p> : (
          <form className="space-y-4" onSubmit={buy}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="mb-1 block text-sm" htmlFor="cs-place">Destination</label><select id="cs-place" className="input" value={place} onChange={(e) => { setPlace(e.target.value); setOfferId(''); }}><option value="">Choose</option>{places.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></div>
              <div><label className="mb-1 block text-sm" htmlFor="cs-plan">Plan</label><select id="cs-plan" className="input" value={offerId} disabled={!place} onChange={(e) => setOfferId(e.target.value)}><option value="">Choose</option>{view.offers.filter((o) => o.destination === place).map((o) => <option key={o.id} value={o.id}>{size(o)}{o.days ? `, ${o.days} days` : ''}: {cash(o.amount)}</option>)}</select></div>
            </div>
            <div>
              <label className="mb-1 block text-sm" htmlFor="cs-workers">Workers, one per line: name, email</label>
              <textarea id="cs-workers" className="input" rows={6} value={workers} onChange={(e) => setWorkers(e.target.value)} placeholder={'Anna Example, anna@example.com\nBen Example, ben@example.com'} spellCheck={false} aria-describedby="cs-count" />
              <p id="cs-count" className={`mt-1 text-xs ${bad.length ? 'text-red-300' : 'text-text-muted'}`} role="status">{bad.length ? `Needs a name and an email address: ${bad.slice(0, 3).map((w) => w.name || w.email).join(', ')}${bad.length > 3 ? ` and ${bad.length - 3} more` : ''}` : `${list.length} ${list.length === 1 ? 'worker' : 'workers'}, at most 100 in one order`}</p>
            </div>
            <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="mb-2 text-text-secondary">Pay with</legend>{view.ways.map((w) => <label key={w} className="flex min-h-[44px] items-center gap-2"><input type="radio" name="way" checked={pay === w} onChange={() => setWay(w)} /> {WAY[w]}</label>)}</fieldset>
            {offer && list.length > 0 && <p className="text-sm">{list.length} × {cash(unit)}{unit < offer.amount && <span className="text-text-muted line-through"> {cash(offer.amount)}</span>} = <strong className="text-lg" data-total>{cash(total)}</strong></p>}
            <button type="submit" className="btn-primary min-h-11" disabled={busy !== '' || !offer || !list.length || list.length > 100 || bad.length > 0}>{busy === 'buy' && <FaSpinner className="animate-spin" aria-hidden />} {pay === 'account' ? 'Order now' : 'Continue to payment'}</button>
          </form>
        )}
      </section>

      <section className="card-dark space-y-4" id="orders">
        <h2 className="heading-md">Orders</h2>
        {!view.orders.length && <p className="text-sm text-text-muted">No orders yet.</p>}
        {view.orders.map((b) => (
          <details key={b.id} className="rounded border border-dark-border p-3 text-sm" open={b === view.orders[0]} data-batch={b.status}>
            <summary className="cursor-pointer">{when(b.createdAt)} · {b.quantity} × {b.planName} · {b.price} · {WAY[b.provider as keyof typeof WAY]} · {b.workers.filter((w) => w.state === 'ready').length} of {b.quantity} ready</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-start">
                <thead><tr className="text-text-muted"><th className="py-2 text-start font-medium">Worker</th><th className="text-start font-medium">eSIM</th><th className="text-start font-medium">Installed</th><th /></tr></thead>
                <tbody>{b.workers.map((w) => (
                  <tr key={w.id} className="border-t border-dark-border">
                    <td className="py-2 pe-3">{w.name}<div className="break-all text-text-muted">{w.email}</div></td>
                    <td className={`pe-3 ${STATE[w.state]?.cls || ''}`}>{STATE[w.state]?.label || w.state}</td>
                    <td className="pe-3">{w.installedAt ? when(w.installedAt) : w.state === 'ready' ? 'Not yet' : ''}</td>
                    <td className="text-end">{w.installToken && <span className="flex flex-wrap justify-end gap-2"><a className="btn-secondary" href={`/i/${w.installToken}`} target="_blank" rel="noreferrer">Install page</a><button type="button" className="btn-secondary" disabled={busy !== ''} onClick={() => mail(w)}>Send again</button></span>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
