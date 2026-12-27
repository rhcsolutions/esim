'use client';

import { useCallback, useEffect, useState } from 'react';

// For a super admin: who can sign in, and the companies whose managers buy
// eSIMs for their workers.

type Role = 'super' | 'operator' | 'manager';
interface Person { id: string; email: string; name: string; role: Role; companyId: string; hasPassword: boolean; totpOn: boolean; lastLoginAt: string }
interface Company { id: string; name: string; currency: string; credit: number; active: boolean; owed: number; owedText: string; creditText: string }
interface View { people: Person[]; companies: Company[]; currencies: string[] }
type Note = { ok: boolean; text: string; link?: string } | null;
interface Worker { id: string; name: string; email: string; state: string }
interface Batch { id: string; createdAt: string; createdBy: string; provider: string; status: string; planName: string; quantity: number; price: string; settledAt: string; workers: Worker[] }

const ROLES: Record<Role, { name: string; about: string }> = {
  super: { name: 'Super admin', about: 'Everything: settings, prices, refunds, people and companies.' },
  operator: { name: 'Operator', about: 'Orders, requests and gift codes. No settings, prices or refunds.' },
  manager: { name: 'Company manager', about: 'Buys eSIMs for the workers of one company, and sees only that company’s orders.' },
};
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export default function Team({ myEmail }: { myEmail: string }) {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [cNote, setCNote] = useState<Note>(null);
  const [adding, setAdding] = useState(false);
  const [who, setWho] = useState({ email: '', name: '', role: 'operator' as Role, companyId: '' });
  const [company, setCompany] = useState<{ id?: string; name: string; currency: string; credit: string; active: boolean } | null>(null);
  const [orders, setOrders] = useState<{ id: string; list: Batch[] } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/team', { cache: 'no-store' }).catch(() => null);
    if (res?.ok) setView(await res.json());
    else setNote({ ok: false, text: 'People and companies could not be read. Reload the page.' });
  }, []);
  useEffect(() => { load(); }, [load]);

  const send = async (body: Record<string, unknown>, tell: (n: Note) => void) => {
    setBusy(true);
    tell(null);
    const res = await fetch('/api/admin/team', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) || {};
    setBusy(false);
    if (j.people) setView({ people: j.people, companies: j.companies, currencies: j.currencies });
    if (!res?.ok) { tell({ ok: false, text: j.error || 'That did not work. Try again.' }); return null; }
    if (j.message) tell({ ok: true, text: j.link ? `${j.message} ${j.emailed ? 'The link to choose a password was emailed to them. You can also send it yourself:' : 'The email could not be sent, so send them this link yourself:'}` : j.message, link: j.link });
    return j;
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await send({ action: 'invite', ...who }, setNote)) { setAdding(false); setWho({ email: '', name: '', role: 'operator', companyId: '' }); }
  };
  const saveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await send({ action: 'company', ...company }, setCNote)) setCompany(null);
  };
  const showOrders = async (id: string) => {
    if (orders?.id === id) return setOrders(null);
    const j = await send({ action: 'orders', id }, setCNote);
    if (j) setOrders({ id, list: j.orders });
  };

  const Line = ({ n }: { n: Note }) => (n ? <div role="status" className={`text-sm ${n.ok ? 'text-emerald-300' : 'text-red-300'}`}>{n.text}{n.link && <code className="rh-ltr mt-1 block break-all rounded border border-dark-border bg-black/20 px-3 py-2 text-text-primary select-all">{n.link}</code>}</div> : null);
  if (!view) return <Line n={note} />;
  const roleOf = (p: Person) => (p.role === 'manager' ? `manager:${p.companyId}` : p.role);
  const RoleOptions = () => (
    <>
      <option value="super">Super admin</option>
      <option value="operator">Operator</option>
      {view.companies.map((c) => <option key={c.id} value={`manager:${c.id}`}>Manager of {c.name}</option>)}
    </>
  );
  const split = (v: string) => (v.startsWith('manager:') ? { role: 'manager' as Role, companyId: v.slice(8) } : { role: v as Role, companyId: '' });

  return (
    <>
      <section className="card-dark space-y-4" id="people">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="heading-md">People</h2>
          {!adding && <button type="button" className="btn-secondary" onClick={() => { setAdding(true); setNote(null); }}>Add a person</button>}
        </div>
        <dl className="space-y-1 text-sm text-text-secondary">
          {Object.values(ROLES).map((r) => <div key={r.name}><dt className="inline font-medium text-text-primary">{r.name}: </dt><dd className="inline">{r.about}</dd></div>)}
        </dl>
        <Line n={note} />
        {adding && (
          <form className="grid gap-4 rounded border border-dark-border p-3 sm:grid-cols-2" onSubmit={invite}>
            <div><label className="mb-1 block text-sm" htmlFor="tm-name">Name</label><input id="tm-name" className="input" autoComplete="off" maxLength={120} value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} /></div>
            <div><label className="mb-1 block text-sm" htmlFor="tm-email">Email</label><input id="tm-email" className="input rh-ltr" type="email" autoComplete="off" required value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} /></div>
            <div>
              <label className="mb-1 block text-sm" htmlFor="tm-role">May do</label>
              <select id="tm-role" className="input" value={who.role === 'manager' ? `manager:${who.companyId}` : who.role} onChange={(e) => setWho({ ...who, ...split(e.target.value) })}><RoleOptions /></select>
              {!view.companies.length && <p className="mt-1 text-xs text-text-muted">To add a company manager, add the company below first.</p>}
            </div>
            <div className="flex items-end gap-2">
              <button className="btn-primary" type="submit" disabled={busy || !who.email}>{busy ? 'Adding…' : 'Add and send the link'}</button>
              <button className="btn-secondary" type="button" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        )}
        <ul className="divide-y divide-dark-border">
          {view.people.map((p) => (
            <li key={p.id} className="space-y-2 py-3 text-sm" data-person={p.email}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-text-primary">{p.name || p.email}</div>
                  <div className="break-all text-text-secondary">{p.name && <>{p.email} · </>}{p.lastLoginAt ? `last sign-in ${when(p.lastLoginAt)}` : 'never signed in'} · <span className={p.totpOn ? '' : 'text-amber-200'}>two-step {p.totpOn ? 'on' : 'off'}</span></div>
                </div>
                {p.email === myEmail ? <span className="text-text-muted">{ROLES[p.role].name} (you)</span> : (
                  <select className="input !w-auto" aria-label={`What ${p.email} may do`} value={roleOf(p)} disabled={busy} onChange={(e) => {
                    const next = split(e.target.value);
                    if (window.confirm(`Change ${p.email} to ${ROLES[next.role].name}? They are signed out and have to sign in again.`)) send({ action: 'role', id: p.id, ...next }, setNote);
                  }}><RoleOptions /></select>
                )}
              </div>
              {p.email !== myEmail && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => send({ action: 'link', id: p.id }, setNote)}>{p.hasPassword ? 'New password link' : 'Send the link again'}</button>
                  {p.totpOn && <button type="button" className="btn-secondary" disabled={busy} onClick={() => window.confirm(`Turn off two-step sign-in for ${p.email}? Do this only when they lost their phone.`) && send({ action: 'reset-totp', id: p.id }, setNote)}>Lost phone</button>}
                  <button type="button" className="btn-danger" disabled={busy} onClick={() => window.confirm(`Remove ${p.email}? They can no longer sign in.`) && send({ action: 'remove', id: p.id }, setNote)}>Remove</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card-dark space-y-4" id="companies">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="heading-md">Companies</h2>
          {!company && <button type="button" className="btn-secondary" onClick={() => { setCompany({ name: '', currency: 'eur', credit: '0', active: true }); setCNote(null); }}>Add a company</button>}
        </div>
        <p className="text-sm text-text-secondary">Add the company here, then add its manager under People. The manager pastes a list of workers, and each worker gets their eSIM by email.</p>
        <Line n={cNote} />
        {company && (
          <form className="grid gap-4 rounded border border-dark-border p-3 sm:grid-cols-2" onSubmit={saveCompany}>
            <div><label className="mb-1 block text-sm" htmlFor="co-name">Company name</label><input id="co-name" className="input" required maxLength={120} autoComplete="off" value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} /></div>
            <div><label className="mb-1 block text-sm" htmlFor="co-currency">Currency</label><select id="co-currency" className="input" value={company.currency} onChange={(e) => setCompany({ ...company, currency: e.target.value })}>{view.currencies.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}</select></div>
            <div><label className="mb-1 block text-sm" htmlFor="co-credit">Limit on account</label><input id="co-credit" className="input" inputMode="decimal" autoComplete="off" value={company.credit} onChange={(e) => setCompany({ ...company, credit: e.target.value })} aria-describedby="co-credit-hint" /><p id="co-credit-hint" className="mt-1 text-xs text-text-muted">Up to this amount the company orders without paying first, and you invoice it. 0: it pays when it orders.</p></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={company.active} onChange={(e) => setCompany({ ...company, active: e.target.checked })} /> Its managers can sign in</label>
            <div className="flex gap-2 sm:col-span-2"><button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save company'}</button><button className="btn-secondary" type="button" onClick={() => setCompany(null)}>Cancel</button></div>
          </form>
        )}
        {!view.companies.length && !company && <p className="text-sm text-text-muted">No company yet.</p>}
        <ul className="divide-y divide-dark-border">
          {view.companies.map((c) => (
            <li key={c.id} className="space-y-2 py-3 text-sm" data-company={c.name}>
              <div><span className="font-medium text-text-primary">{c.name}</span>{!c.active && <span className="text-amber-200"> · closed</span>}<div className="text-text-secondary">{c.credit > 0 ? `On account: ${c.owedText} of ${c.creditText} used` : `Pays when it orders, in ${c.currency.toUpperCase()}`}{c.credit === 0 && c.owed > 0 ? ` · still owes ${c.owedText}` : ''}</div></div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" disabled={busy} aria-expanded={orders?.id === c.id} onClick={() => showOrders(c.id)}>Orders</button>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setCompany({ id: c.id, name: c.name, currency: c.currency, credit: String(c.credit / 100), active: c.active }); setCNote(null); }}>Change</button>
                {c.owed > 0 && <button type="button" className="btn-secondary" disabled={busy} onClick={() => window.confirm(`Has ${c.name} paid ${c.owedText}?`) && send({ action: 'settle', id: c.id }, setCNote)}>Mark {c.owedText} as paid</button>}
              </div>
              {orders?.id === c.id && (orders.list.length ? (
                <ul className="space-y-2">{orders.list.map((b) => <li key={b.id} className="rounded border border-dark-border p-3"><div>{when(b.createdAt)} · {b.quantity} × {b.planName} · {b.price}</div><div className="text-text-muted">{b.createdBy} · {b.provider === 'account' ? (b.settledAt ? 'on account, paid' : 'on account, not paid') : b.status} · {b.workers.filter((w) => w.state === 'ready').length} of {b.quantity} eSIMs ready</div></li>)}</ul>
              ) : <p className="text-text-muted">No orders yet.</p>)}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
