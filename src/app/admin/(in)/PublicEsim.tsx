'use client';

import { useCallback, useEffect, useState } from 'react';
import { FaCheck, FaCopy, FaExclamationTriangle, FaGift, FaInbox, FaSpinner } from 'react-icons/fa';
import PlanPicker, { EMPTY_PICK, type Pick, type PickPlan, type PickVariant } from './PlanPicker';

// The two admin cards behind the public eSIM page (/): gift codes the
// owner hands out, and the requests visitors send for the owner to decide.

interface Gift {
  code: string; display: string; link: string; createdAt: string; label: string; mode: string;
  esimVariant: string; planReference: string; planName: string; maxUses: number; uses: number; expiresAt: string; disabled: boolean;
}
interface Registration {
  id: string; createdAt: string; kind: 'gift' | 'request' | 'business'; status: 'ordering' | 'ordered' | 'failed' | 'waiting' | 'declined' | 'handled';
  name: string; email: string; giftCode: string; destination: string; message: string; orderId: string; decidedBy: string; error: string;
}

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' });
const SANDBOX_NOTE = 'This is a sandbox eSIM. It cannot be installed on a phone, so its plan gives no real data.';

function placeName(code: string): string {
  if (!code) return '';
  if (code === 'global') return 'Several countries or worldwide';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn-secondary text-xs px-3 py-2 min-h-[44px] flex items-center gap-1"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch { /* clipboard refused: the value is on screen */ }
      }}
    >
      {done ? <FaCheck aria-hidden="true" /> : <FaCopy aria-hidden="true" />} {done ? 'Copied' : label}
    </button>
  );
}

const REG_STATUS: Record<Registration['status'], { label: string; cls: string }> = {
  waiting: { label: 'Waiting for your decision', cls: 'text-amber-300' },
  ordering: { label: 'Being ordered', cls: 'text-amber-300' },
  ordered: { label: 'eSIM ordered', cls: 'text-emerald-300' },
  failed: { label: 'Not ordered', cls: 'text-red-300' },
  declined: { label: 'Declined', cls: 'text-text-muted' },
  handled: { label: 'Handled', cls: 'text-emerald-300' },
};

export default function PublicEsim({
  variants,
  staticPlans,
  mode,
  publicUrl,
  onOrdered,
}: {
  variants: PickVariant[];
  staticPlans: Record<string, PickPlan[]>;
  mode: 'test' | 'live';
  publicUrl: string;
  /** An approval placed an order: the page refreshes its order list. */
  onOrdered: () => void;
}) {
  const [gifts, setGifts] = useState<Gift[] | null>(null);
  const [regs, setRegs] = useState<Registration[] | null>(null);
  const [loadError, setLoadError] = useState('');

  // New gift code
  const [making, setMaking] = useState(false);
  const [giftPick, setGiftPick] = useState<Pick>(EMPTY_PICK);
  const [giftLabel, setGiftLabel] = useState('');
  const [giftUses, setGiftUses] = useState('1');
  const [giftLastDay, setGiftLastDay] = useState('');
  const [giftPaid, setGiftPaid] = useState(false);
  const [giftBusy, setGiftBusy] = useState(false);
  const [giftMsg, setGiftMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAllGifts, setShowAllGifts] = useState(false);

  // Deciding a request
  const [deciding, setDeciding] = useState('');
  const [reqPick, setReqPick] = useState<Pick>(EMPTY_PICK);
  const [reqPaid, setReqPaid] = useState(false);
  const [reqBusy, setReqBusy] = useState('');
  const [reqMsg, setReqMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => {
    try {
      const [g, r] = await Promise.all([
        fetch('/api/admin/firsty/gifts', { credentials: 'include', cache: 'no-store' }),
        fetch('/api/admin/firsty/requests', { credentials: 'include', cache: 'no-store' }),
      ]);
      if (!g.ok || !r.ok) throw new Error(g.status === 401 || r.status === 401 ? 'Your session has ended. Sign in again.' : 'The gift codes and requests could not be read.');
      setGifts((await g.json()).gifts || []);
      setRegs((await r.json()).registrations || []);
      setLoadError('');
    } catch (e: any) {
      setLoadError(e?.message || 'The gift codes and requests could not be read.');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const makeGift = async (e: React.FormEvent) => {
    e.preventDefault();
    setGiftMsg(null);
    if (!giftPick.variant) return setGiftMsg({ ok: false, text: 'Choose the eSIM type.' });
    if (!giftPick.plan) return setGiftMsg({ ok: false, text: 'Choose a plan.' });
    const uses = Number(giftUses);
    if (!Number.isInteger(uses) || uses < 1 || uses > 500) return setGiftMsg({ ok: false, text: 'Enter how many times the code can be used: 1 to 500.' });
    if (giftPick.paid && !giftPaid) return setGiftMsg({ ok: false, text: 'Tick the box to confirm that each use orders a real, paid eSIM.' });
    setGiftBusy(true);
    try {
      const res = await fetch('/api/admin/firsty/gifts', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: giftLabel, esimVariant: giftPick.variant, planReference: giftPick.plan, maxUses: uses, expiresAt: giftLastDay, confirmPaid: giftPaid }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      setGiftMsg({ ok: true, text: `Code ${j.gift.display} is ready. Copy the code or its link below and send it to the person.` });
      setGiftLabel(''); setGiftUses('1'); setGiftLastDay(''); setGiftPaid(false); setMaking(false);
      await load();
    } catch (err: any) {
      setGiftMsg({ ok: false, text: err?.message || 'The code could not be made.' });
    } finally {
      setGiftBusy(false);
    }
  };

  const switchGift = async (g: Gift) => {
    setGiftMsg(null);
    try {
      const res = await fetch('/api/admin/firsty/gifts', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: g.code, disabled: !g.disabled }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      await load();
    } catch (err: any) {
      setGiftMsg({ ok: false, text: err?.message || 'The code could not be changed.' });
    }
  };

  const handled = async (r: Registration) => {
    setReqMsg(null);
    setReqBusy(`handled:${r.id}`);
    const res = await fetch('/api/admin/firsty/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, action: 'handled' }) }).catch(() => null);
    const j = await res?.json().catch(() => ({}));
    if (Array.isArray(j?.registrations)) setRegs(j.registrations);
    if (!res?.ok) setReqMsg({ ok: false, text: j?.error || 'That did not work.' });
    setReqBusy('');
  };

  const decide = async (r: Registration, action: 'approve' | 'decline') => {
    setReqMsg(null);
    if (action === 'approve') {
      if (!reqPick.variant) return setReqMsg({ ok: false, text: 'Choose the eSIM type.' });
      if (!reqPick.plan) return setReqMsg({ ok: false, text: 'Choose a plan.' });
      if (reqPick.paid && !reqPaid) return setReqMsg({ ok: false, text: 'Tick the box to confirm a real, paid eSIM.' });
    }
    setReqBusy(`${action}:${r.id}`);
    try {
      const res = await fetch('/api/admin/firsty/requests', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'approve' ? { id: r.id, action, esimVariant: reqPick.variant, planReference: reqPick.plan, confirmPaid: reqPaid } : { id: r.id, action }),
      });
      const j = await res.json().catch(() => ({}));
      if (Array.isArray(j?.registrations)) setRegs(j.registrations);
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      if (action === 'decline') setReqMsg({ ok: true, text: `Declined the request from ${r.name}. Nothing was ordered and no email was sent.` });
      else if (j.order?.status !== 'complete') setReqMsg({ ok: false, text: `The eSIM for ${r.name} was ordered but is not finished: ${j.order?.error || 'no answer yet'}. Use Try again on the order below; the email goes out once it is ready.` });
      else setReqMsg(j.emailed ? { ok: true, text: `Ordered. The eSIM was emailed to ${r.email}.` } : { ok: false, text: `Ordered, but the email to ${r.email} could not be sent. Open Install details on the order below and send it from there.` });
      setDeciding(''); setReqPaid(false);
      if (action === 'approve') onOrdered();
    } catch (err: any) {
      setReqMsg({ ok: false, text: err?.message || 'That did not work.' });
    } finally {
      setReqBusy('');
    }
  };

  const waiting = (regs || []).filter((r) => r.kind !== 'gift' && r.status === 'waiting');
  const history = (regs || []).filter((r) => r.kind === 'gift' || r.status !== 'waiting');
  const now = new Date().toISOString();
  const giftState = (g: Gift) =>
    g.disabled ? 'Switched off' : g.uses >= g.maxUses ? 'Used up' : g.expiresAt && g.expiresAt <= now ? 'Expired' : g.mode !== mode ? `Made in ${g.mode === 'live' ? 'Live' : 'Test'} mode: not usable now` : 'Active';
  const shownGifts = showAllGifts ? gifts || [] : (gifts || []).slice(0, 5);

  return (
    <>
      {loadError && <div className="rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" role="alert">{loadError}</div>}

      <div className="card-dark p-4 space-y-3 text-sm" id="firsty-requests">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="heading-md flex items-center gap-2"><FaInbox aria-hidden="true" /> Requests{waiting.length > 0 && <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs text-amber-200">{waiting.length} waiting</span>}</h2>
          <a href={publicUrl} target="_blank" rel="noreferrer" className="underline text-text-secondary">Open the public page</a>
        </div>
        <p className="text-text-secondary">People who asked for an eSIM on the public page. Approving orders the plan you choose and emails them the eSIM. Declining orders nothing and sends nothing. Companies that asked for a business offer are here too.</p>
        {reqMsg && <p className={`rounded border p-3 ${reqMsg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-red-500/30 bg-red-500/10 text-red-300'}`} role="status">{reqMsg.text}</p>}
        {regs && waiting.length === 0 && <p className="text-text-muted">No request is waiting.</p>}
        {waiting.map((r) => (
          <div key={r.id} className="rounded border border-dark-border p-3 space-y-3" data-request={r.id}>
            <div>
              <div className="text-text-primary font-medium">{r.name}</div>
              <div className="text-text-secondary break-all">{r.email} · {r.kind === 'business' ? 'Business offer' : placeName(r.destination)} · {when(r.createdAt)}</div>
              {r.message && <div className="mt-1 text-text-secondary whitespace-pre-wrap break-words">{r.message}</div>}
              {r.error && <div className="mt-1 text-xs text-red-300">Last try: {r.error}</div>}
            </div>
            {r.kind === 'business' ? (
              <div className="flex flex-wrap gap-2">
                <a className="btn-primary min-h-[44px]" href={`mailto:${r.email}?subject=${encodeURIComponent('Travel eSIMs for your company')}`}>Write an offer</a>
                <a className="btn-secondary min-h-[44px]" href="/admin/account#companies">Add the company</a>
                <button type="button" className="btn-secondary min-h-[44px]" disabled={!!reqBusy} onClick={() => handled(r)}>Mark as handled</button>
              </div>
            ) : deciding === r.id ? (
              <div className="space-y-3">
                <PlanPicker id={`firsty-req-${r.id.slice(0, 8)}`} variants={variants} staticPlans={staticPlans} initialDestination={r.destination} onChange={setReqPick} />
                {reqPick.sandbox && (
                  <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 flex gap-2"><FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden="true" /> {SANDBOX_NOTE}</p>
                )}
                {reqPick.paid && (
                  <label className="flex items-start gap-3 rounded border border-red-500/30 bg-red-500/10 p-3 text-text-primary">
                    <input type="checkbox" className="mt-1" checked={reqPaid} onChange={(e) => setReqPaid(e.target.checked)} />
                    <span>This is a real eSIM. I understand it is charged to our balance at the supplier.</span>
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary min-h-[44px] flex items-center gap-2" disabled={!!reqBusy} onClick={() => decide(r, 'approve')}>
                    {reqBusy === `approve:${r.id}` && <FaSpinner className="animate-spin" aria-hidden="true" />} {reqBusy === `approve:${r.id}` ? 'Ordering…' : 'Order and email the eSIM'}
                  </button>
                  <button type="button" className="btn-secondary min-h-[44px]" disabled={!!reqBusy} onClick={() => { setDeciding(''); setReqPaid(false); }}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary min-h-[44px]" disabled={!!reqBusy} onClick={() => { setDeciding(r.id); setReqPick(EMPTY_PICK); setReqPaid(false); setReqMsg(null); }}>Approve…</button>
                <button type="button" className="btn-danger min-h-[44px] flex items-center gap-2" disabled={!!reqBusy} onClick={() => decide(r, 'decline')}>
                  {reqBusy === `decline:${r.id}` && <FaSpinner className="animate-spin" aria-hidden="true" />} Decline
                </button>
              </div>
            )}
          </div>
        ))}
        {history.length > 0 && (
          <div>
            <button type="button" className="underline text-text-secondary min-h-[44px]" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
              {showHistory ? 'Hide' : 'Show'} earlier registrations ({history.length})
            </button>
            {showHistory && (
              <ul className="mt-2 space-y-2">
                {history.slice(0, 50).map((r) => (
                  <li key={r.id} className="rounded border border-dark-border p-3">
                    <div className="text-text-primary">{r.name} <span className="text-text-muted">· {r.kind === 'gift' ? `Gift code ${r.giftCode}` : r.kind === 'business' ? 'Business offer' : `Request, ${placeName(r.destination)}`}</span></div>
                    <div className="text-text-secondary break-all">{r.email} · {when(r.createdAt)}</div>
                    <div className={`text-xs mt-1 ${REG_STATUS[r.status]?.cls || ''}`}>{REG_STATUS[r.status]?.label || r.status}{r.decidedBy && r.kind !== 'gift' ? ` by ${r.decidedBy}` : ''}</div>
                    {r.error && <div className="text-xs text-red-300 mt-1">{r.error}</div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="card-dark p-4 space-y-3 text-sm" id="firsty-gifts">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="heading-md flex items-center gap-2"><FaGift aria-hidden="true" /> Gift codes</h2>
          {!making && <button type="button" className="btn-secondary min-h-[44px]" onClick={() => { setMaking(true); setGiftMsg(null); setGiftPick(EMPTY_PICK); }}>New gift code</button>}
        </div>
        <p className="text-text-secondary">A code gives one plan to whoever enters it on the public page, with their name and email. The eSIM is ordered at that moment and emailed to them.</p>
        {giftMsg && <p className={`rounded border p-3 ${giftMsg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : 'border-red-500/30 bg-red-500/10 text-red-300'}`} role="status">{giftMsg.text}</p>}

        {making && (
          <form onSubmit={makeGift} className="rounded border border-dark-border p-3 space-y-3" noValidate>
            <PlanPicker id="firsty-gift" variants={variants} staticPlans={staticPlans} onChange={setGiftPick} />
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="text-text-secondary">Who it is for (optional)</span>
                <input id="firsty-gift-label" className="input w-full mt-1 min-h-[44px]" value={giftLabel} onChange={(e) => setGiftLabel(e.target.value)} maxLength={120} autoComplete="off" />
              </label>
              <label className="block">
                <span className="text-text-secondary">Times it can be used</span>
                <input id="firsty-gift-uses" className="input w-full mt-1 min-h-[44px]" type="number" inputMode="numeric" min={1} max={500} value={giftUses} onChange={(e) => setGiftUses(e.target.value)} />
              </label>
              <label className="block">
                <span className="text-text-secondary">Last day (optional)</span>
                <input id="firsty-gift-lastday" className="input w-full mt-1 min-h-[44px]" type="date" value={giftLastDay} onChange={(e) => setGiftLastDay(e.target.value)} />
              </label>
            </div>
            {giftPick.sandbox && (
              <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 flex gap-2"><FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden="true" /> {SANDBOX_NOTE}</p>
            )}
            {giftPick.paid && (
              <label className="flex items-start gap-3 rounded border border-red-500/30 bg-red-500/10 p-3 text-text-primary">
                <input id="firsty-gift-paid" type="checkbox" className="mt-1" checked={giftPaid} onChange={(e) => setGiftPaid(e.target.checked)} />
                <span>Each use of this code orders a real eSIM, charged to our balance at the supplier{Number(giftUses) > 1 ? `: up to ${Number(giftUses) || 0} eSIMs` : ''}.</span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-primary min-h-[44px] flex items-center gap-2" disabled={giftBusy}>
                {giftBusy && <FaSpinner className="animate-spin" aria-hidden="true" />} {giftBusy ? 'Making…' : 'Make the code'}
              </button>
              <button type="button" className="btn-secondary min-h-[44px]" disabled={giftBusy} onClick={() => setMaking(false)}>Cancel</button>
            </div>
          </form>
        )}

        {gifts && gifts.length === 0 && !making && <p className="text-text-muted">No gift code yet.</p>}
        {shownGifts.map((g) => {
          const state = giftState(g);
          return (
            <div key={g.code} className="rounded border border-dark-border p-3 space-y-2" data-gift={g.display}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="font-mono text-base text-text-primary">{g.display}</span>
                <span className={`text-xs ${state === 'Active' ? 'text-emerald-300' : 'text-amber-300'}`}>{state}</span>
              </div>
              <div className="text-text-secondary">
                {g.planName || g.planReference} · {g.esimVariant === 'sandbox' ? 'Sandbox' : 'Real'} · used {g.uses} of {g.maxUses}
                {g.expiresAt ? ` · until ${day(g.expiresAt)}` : ''}{g.label ? ` · for ${g.label}` : ''}
              </div>
              <div className="flex flex-wrap gap-2">
                <CopyButton value={g.display} label="Copy code" />
                <CopyButton value={g.link} label="Copy link" />
                <button type="button" className="btn-secondary text-xs px-3 py-2 min-h-[44px]" onClick={() => switchGift(g)}>{g.disabled ? 'Switch on' : 'Switch off'}</button>
              </div>
            </div>
          );
        })}
        {gifts && gifts.length > 5 && (
          <button type="button" className="underline text-text-secondary min-h-[44px]" aria-expanded={showAllGifts} onClick={() => setShowAllGifts((v) => !v)}>
            {showAllGifts ? 'Show fewer' : `Show all ${gifts.length} codes`}
          </button>
        )}
      </div>
    </>
  );
}
