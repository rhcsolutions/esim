'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import PublicEsim from './PublicEsim';
import Payments from './Payments';
import { COUNTRY_CODES, GLOBAL_DESTINATION } from '@/lib/firsty/countries';
import { FaSpinner, FaSyncAlt, FaCopy, FaCheck, FaExternalLinkAlt, FaQrcode, FaRedo, FaExclamationTriangle, FaSimCard, FaBell, FaEnvelope } from 'react-icons/fa';

interface Variant { esimVariant: string; name: string; description: string; paid: boolean; byDestination: boolean }
interface Plan { planReference: string; name: string; type: string; region: string; allowance: string; validity: string; recurring: boolean; renewal: string }
interface Order {
  id: string; createdAt: string; createdBy: string; mode: string; customerRef: string; customerName: string; customerEmail: string; note: string;
  esimVariant: string; planReference: string; planName: string; status: 'ordering' | 'esim_ordered' | 'complete' | 'failed';
  profileReference: string; esimReference: string; iccid: string; packageReference: string; error: string; sandbox: boolean;
  source: string; emailedAt: string; installedAt: string; activatedAt: string; terminatedAt: string;
}
interface Overview {
  configured: boolean; connected: boolean; mode: 'test' | 'live'; clientId: string; error: string;
  variants: Variant[]; plans: Record<string, Plan[]>; esims: { count: number | null; limit: number | null; more: boolean }; topUpUrl: string; access: { balance: number; error: string; alerts: boolean } | null; orders: Order[];
}
interface PackageInfo { packageReference: string; planReference: string; status: string; total: string; remaining: string; expiresAt: string }
interface Handover {
  order: Order; sandbox: boolean; status: string; lifecycleStatus: string; iccid: string; activationCode: string;
  smdpAddress: string; matchingId: string; qrDataUrl: string; iosLink: string; androidLink: string; packages: PackageInfo[]; installPageUrl: string;
}
interface Alerts {
  ready: boolean; registeredMode: string; mode: string; url: string; lastEventAt: string;
  events: { receivedAt: string; type: string; label: string; customer: string; orderId: string }[];
}

const SOURCE: Record<string, string> = { admin: 'Admin', gift: 'Gift code', request: 'Request', paid: 'Paid', company: 'Company' };

const SANDBOX = 'sandbox';
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const SANDBOX_NOTE = 'This is a sandbox eSIM. It cannot be installed on a phone, so its plan gives no real data.';

/** What a plan is, in one line: name, where it works, how much data, for how long, and whether it renews. */
const planLabel = (p: Plan) =>
  [p.name, p.region, p.allowance, p.validity, p.recurring ? `renews every ${p.renewal || 'period'}` : '']
    .filter((x, i, a) => x && a.indexOf(x) === i)
    .join(' · ');

const STATUS: Record<Order['status'], { label: string; cls: string }> = {
  complete: { label: 'Ready', cls: 'text-emerald-300' },
  esim_ordered: { label: 'Ordered, not finished', cls: 'text-amber-300' },
  ordering: { label: 'No answer yet', cls: 'text-amber-300' },
  failed: { label: 'Refused', cls: 'text-red-300' },
};

function CopyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch { /* clipboard not available */ }
  };
  return (
    <div>
      <div className="text-xs text-text-muted mb-1">{label}</div>
      <div className="flex items-stretch gap-2">
        <code className="flex-1 min-w-0 break-all rounded border border-dark-border bg-black/20 px-3 py-2 text-sm text-text-primary">{value || 'Not available'}</code>
        <button type="button" onClick={copy} disabled={!value} className="btn-secondary text-xs px-3 flex items-center gap-1 shrink-0" aria-label={`Copy ${label}`}>
          {done ? <FaCheck aria-hidden="true" /> : <FaCopy aria-hidden="true" />} {done ? 'Copied' : 'Copy'}
        </button>
      </div>
      {hint && <p className="text-xs text-text-muted mt-1">{hint}</p>}
    </div>
  );
}

export default function Esims({ isSuper }: { isSuper: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [variant, setVariant] = useState('');
  const [plan, setPlan] = useState('');
  const [destination, setDestination] = useState('');
  const [destPlans, setDestPlans] = useState<{ plans: Plan[]; more: boolean } | null>(null);
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansError, setPlansError] = useState('');
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [formError, setFormError] = useState('');

  const [handover, setHandover] = useState<Handover | null>(null);
  const [handoverFor, setHandoverFor] = useState('');
  const [handoverError, setHandoverError] = useState('');
  const [busyId, setBusyId] = useState('');
  const handoverRef = useRef<HTMLDivElement>(null);

  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [alertsBusy, setAlertsBusy] = useState('');
  const [alertsMsg, setAlertsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showEvents, setShowEvents] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadAlerts = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/firsty/alerts', { credentials: 'include', cache: 'no-store' });
      if (res.ok) setAlerts(await res.json());
    } catch { /* the card stays as it was */ }
  }, []);
  useEffect(() => { loadAlerts(); }, [loadAlerts]);

  const alertsAction = async (action: 'enable' | 'disable' | 'report') => {
    setAlertsBusy(action);
    setAlertsMsg(null);
    try {
      const res = await fetch('/api/admin/firsty/alerts', action === 'disable'
        ? { method: 'DELETE', credentials: 'include' }
        : { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
      const j = await res.json().catch(() => ({}));
      if (j?.status) setAlerts(j.status);
      if (!res.ok || j?.ok === false) throw new Error(j?.error || `HTTP ${res.status}`);
      setAlertsMsg({ ok: true, text: action === 'enable' ? 'Alerts are on. Firsty will now tell this site about each eSIM.' : action === 'disable' ? 'Alerts are off.' : 'The daily report was sent.' });
    } catch (e: any) {
      setAlertsMsg({ ok: false, text: e?.message || 'That did not work' });
    } finally {
      setAlertsBusy('');
    }
  };

  const sendEmail = async () => {
    if (!handover) return;
    setEmailBusy(true);
    setEmailMsg(null);
    try {
      const res = await fetch(`/api/admin/firsty/orders/${handover.order.id}/email`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: emailTo.trim() }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      setEmailMsg({ ok: true, text: `Sent to ${j.to}.` });
      load();
    } catch (e: any) {
      setEmailMsg({ ok: false, text: `Not sent: ${e?.message || 'the email could not be sent'}` });
    } finally {
      setEmailBusy(false);
    }
  };

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/firsty${fresh ? '?fresh=1' : ''}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(res.status === 401 ? 'Your session has ended. Sign in again.' : `HTTP ${res.status}`);
      setData(await res.json());
      setLoadError('');
    } catch (e: any) {
      setLoadError(e?.message || 'Could not load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Keep the chosen eSIM type and plan valid as the catalogue arrives. The type
  // is never chosen for the user when there is more than one.
  const variants = data?.variants || [];
  const chosen = variants.find((v) => v.esimVariant === variant);
  // A real eSIM type has thousands of plans, so they are read for one destination at a time.
  const byDestination = !!chosen?.byDestination;
  const plans = useMemo(
    () => (byDestination ? destPlans?.plans || [] : (variant && data?.plans[variant]) || []),
    [byDestination, destPlans, variant, data],
  );

  const countries = useMemo(() => {
    let nameOf = (code: string) => code;
    try {
      const names = new Intl.DisplayNames(['en'], { type: 'region' });
      nameOf = (code) => names.of(code) || code;
    } catch { /* older browser: codes only */ }
    return COUNTRY_CODES.map((code) => ({ code, name: nameOf(code) })).sort((a, b) => a.name.localeCompare(b.name));
  }, []);

  useEffect(() => {
    if (!byDestination || !destination) {
      setDestPlans(null);
      setPlansError('');
      setPlansLoading(false);
      return;
    }
    let stale = false;
    setDestPlans(null);
    setPlansError('');
    setPlansLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/admin/firsty/plans?variant=${encodeURIComponent(variant)}&destination=${encodeURIComponent(destination)}`, { credentials: 'include', cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j?.error || (res.status === 401 ? 'Your session has ended. Sign in again.' : `HTTP ${res.status}`));
        if (!stale) setDestPlans({ plans: Array.isArray(j.plans) ? j.plans : [], more: !!j.more });
      } catch (e: any) {
        if (!stale) setPlansError(e?.message || 'The plans could not be read');
      } finally {
        if (!stale) setPlansLoading(false);
      }
    })();
    return () => { stale = true; };
  }, [byDestination, variant, destination]);
  useEffect(() => {
    if (variant && !variants.some((v) => v.esimVariant === variant)) setVariant('');
    if (!variant && variants.length === 1) setVariant(variants[0].esimVariant);
  }, [variants, variant]);
  useEffect(() => {
    if (plan && !plans.some((p) => p.planReference === plan)) setPlan('');
    if (!plan && plans.length === 1) setPlan(plans[0].planReference);
  }, [plans, plan]);

  const picked = plans.find((p) => p.planReference === plan);
  const isSandbox = variant === SANDBOX;
  const full = data?.esims.limit != null && data.esims.count != null && data.esims.count >= data.esims.limit;

  const showHandover = async (id: string) => {
    setHandoverFor(id);
    setHandover(null);
    setHandoverError('');
    setEmailMsg(null);
    setEmailTo('');
    setTimeout(() => handoverRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    try {
      const res = await fetch(`/api/admin/firsty/orders/${id}`, { credentials: 'include', cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      setHandover(j);
      setEmailTo(j?.order?.customerEmail || '');
    } catch (e: any) {
      setHandoverError(e?.message || 'Could not read the eSIM');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim()) return setFormError('Enter the customer’s name.');
    if (!variant) return setFormError('Choose the eSIM type.');
    if (byDestination && !destination) return setFormError('Choose the destination.');
    if (!plan) return setFormError('Choose a plan.');
    if (chosen?.paid && !confirmPaid) return setFormError('Tick the box to confirm a real, paid eSIM.');
    setOrdering(true);
    try {
      const res = await fetch('/api/admin/firsty', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName: name, customerEmail: email, customerRef: ref, note, esimVariant: variant, planReference: plan, confirmPaid }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      const order: Order = j.order;
      setName(''); setEmail(''); setRef(''); setNote(''); setConfirmPaid(false);
      await load();
      if (order.status === 'failed') setFormError(order.error || 'The supplier refused the order.');
      else if (order.esimReference) showHandover(order.id);
    } catch (err: any) {
      setFormError(err?.message || 'The order could not be sent');
    } finally {
      setOrdering(false);
    }
  };

  const retry = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/firsty/orders/${id}`, { method: 'POST', credentials: 'include' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
      await load();
      if (j?.order?.status === 'complete') showHandover(id);
    } catch (e: any) {
      setLoadError(e?.message || 'Could not retry');
    } finally {
      setBusyId('');
    }
  };

  return (
    <>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="heading-xl">eSIMs</h1>
            <p className="text-sm text-text-secondary">Order an eSIM for a customer, put a data plan on it, and hand over the code that installs it.</p>
          </div>
          <button type="button" onClick={() => load(true)} disabled={loading} className="btn-secondary flex items-center gap-2">
            {loading ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaSyncAlt aria-hidden="true" />} Refresh
          </button>
        </div>

        {loadError && <div className="rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" role="alert">{loadError}</div>}

        {data && !data.configured && (
          <div className="rounded border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            <p className="font-medium">Firsty is not connected yet.</p>
            <p className="mt-1 text-text-secondary">
              In the Firsty partner area, open Integration, then API credentials, and choose Create credentials: the live partner area for real eSIMs, the test one for testing. Then save the client ID and secret on the{' '}
              <Link href="/admin/settings#firsty" className="underline text-text-primary">Firsty section in Settings</Link>.
            </p>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              <a href="https://partner-area.firsty.app/api-credentials" target="_blank" rel="noreferrer" className="underline text-text-primary">Live credentials</a>
              <a href="https://partner-area.test.firsty.app/api-credentials" target="_blank" rel="noreferrer" className="underline text-text-primary">Test credentials</a>
            </p>
          </div>
        )}

        {data && data.configured && !data.connected && (
          <div className="rounded border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300" role="alert">
            <p className="font-medium">Firsty did not answer as expected.</p>
            <p className="mt-1">{data.error}</p>
          </div>
        )}

        {data && data.connected && (
          <div className="card-dark p-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span className="flex items-center gap-2 text-text-primary"><FaSimCard className="text-emerald-300" aria-hidden="true" /> Connected</span>
            <span className="text-text-secondary">Environment: <span className="text-text-primary">{data.mode === 'live' ? 'Live' : 'Test'}</span></span>
            <span className="text-text-secondary">Client ID: <span className="text-text-primary">{data.clientId}</span></span>
            {data.esims.count != null && (
              <span className="text-text-secondary">
                eSIMs on the account: <span className={full ? 'text-red-300' : 'text-text-primary'}>{data.esims.count}{data.esims.more ? '+' : ''}{data.esims.limit != null ? ` of ${data.esims.limit}` : ''}</span>
              </span>
            )}
          </div>
        )}

        {data?.access && (
          <div className="card-dark p-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm" id="esim-access">
            <span className="flex items-center gap-2 text-text-primary"><FaSimCard className={data.access.error ? 'text-red-300' : 'text-emerald-300'} aria-hidden="true" /> eSIM Access</span>
            {data.access.error
              ? <span className="text-red-300">{data.access.error}</span>
              : <span className="text-text-secondary">Balance: <span className={data.access.balance < 2000 ? 'text-amber-300' : 'text-text-primary'}>${(data.access.balance / 100).toFixed(2)}</span></span>}
            {!data.access.alerts && <span className="text-text-secondary">Alerts are off: press “Connect and test” in <Link href="/admin/settings#esimaccess" className="underline text-text-primary">Settings</Link>.</span>}
          </div>
        )}

        {data && data.connected && alerts && (
          <div className="card-dark p-4 space-y-3 text-sm" id="firsty-alerts">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-text-primary font-medium">
                  <FaBell className={alerts.ready ? 'text-emerald-300' : 'text-text-muted'} aria-hidden="true" />
                  Alerts: {alerts.ready ? 'on' : 'off'}
                </div>
                <p className="text-text-secondary mt-1">
                  {alerts.ready
                    ? `Firsty tells this site when an eSIM is installed, goes live, uses up its plan or is cancelled. You get each one by Telegram and email.${alerts.lastEventAt ? ` Last event: ${when(alerts.lastEventAt)}.` : ' No event received yet.'}`
                    : 'Turn this on to hear, by Telegram and email, when an eSIM is installed, goes live, uses up its plan or is cancelled. Orders are reported either way.'}
                </p>
                {alerts.ready && alerts.registeredMode && alerts.registeredMode !== alerts.mode && (
                  <p className="text-amber-300 mt-1">These alerts were set up for the {alerts.registeredMode === 'live' ? 'Live' : 'Test'} account. Turn them on again for the {alerts.mode === 'live' ? 'Live' : 'Test'} one.</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {isSuper && (!alerts.ready || alerts.registeredMode !== alerts.mode) && (
                  <button type="button" className="btn-primary text-sm min-h-[44px] sm:min-h-0" onClick={() => alertsAction('enable')} disabled={!!alertsBusy}>
                    {alertsBusy === 'enable' ? 'Turning on…' : 'Turn on alerts'}
                  </button>
                )}
                {isSuper && alerts.ready && (
                  <button type="button" className="btn-secondary text-sm min-h-[44px] sm:min-h-0" onClick={() => alertsAction('disable')} disabled={!!alertsBusy}>
                    {alertsBusy === 'disable' ? 'Turning off…' : 'Turn off'}
                  </button>
                )}
                <button type="button" className="btn-secondary text-sm min-h-[44px] sm:min-h-0" onClick={() => alertsAction('report')} disabled={!!alertsBusy}>
                  {alertsBusy === 'report' ? 'Sending…' : 'Send daily report now'}
                </button>
              </div>
            </div>
            {alertsMsg && <p className={alertsMsg.ok ? 'text-emerald-300' : 'text-red-300'} role={alertsMsg.ok ? 'status' : 'alert'}>{alertsMsg.text}</p>}
            {alerts.events.length > 0 && (
              <div>
                <button type="button" className="underline text-text-secondary min-h-[44px] sm:min-h-0" onClick={() => setShowEvents((v) => !v)} aria-expanded={showEvents}>
                  {showEvents ? 'Hide' : 'Show'} the latest events ({alerts.events.length})
                </button>
                {showEvents && (
                  <ul className="mt-2 space-y-1">
                    {alerts.events.map((e, i) => (
                      <li key={`${e.receivedAt}-${i}`} className="flex flex-wrap gap-x-3 text-text-secondary">
                        <span className="text-text-muted">{when(e.receivedAt)}</span>
                        <span className="text-text-primary">{e.label}</span>
                        <span>{e.customer || 'not ordered from this site'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {data && data.connected && data.mode === 'test' && (
          <div className="rounded border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-text-secondary">
            <p>
              <span className="text-amber-200 font-medium">Test account.</span> Sandbox eSIMs are free, but they cannot be installed on a phone and their plans give no real data.
              The account holds {data.esims.limit} eSIMs in all, so order only what you need.
            </p>
            <p className="mt-2">
              Adding credit unlocks real eSIMs:{' '}
              <a href={data.topUpUrl} target="_blank" rel="noreferrer" className="underline text-text-primary">top up in the Firsty partner area <FaExternalLinkAlt className="inline text-xs" aria-hidden="true" /></a>
            </p>
          </div>
        )}

        {data && data.connected && (
          <PublicEsim variants={variants} staticPlans={data.plans} mode={data.mode} publicUrl="/" onOrdered={() => load()} />
        )}

        {data && data.connected && <Payments isSuper={isSuper} variants={variants} staticPlans={data.plans} onOrdered={() => load()} />}

        {data && data.connected && (
          <form id="firsty-order" onSubmit={submit} className="card-cyber p-5 space-y-4" noValidate>
            <h2 className="heading-md">Order an eSIM</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-text-secondary">Customer name</span>
                <input className="input w-full mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" required />
              </label>
              <label className="block text-sm">
                <span className="text-text-secondary">Customer email (optional)</span>
                <input className="input w-full mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="off" />
              </label>
              <label className="block text-sm">
                <span className="text-text-secondary">Customer ID (optional)</span>
                <input className="input w-full mt-1" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={255} autoComplete="off" placeholder="Created for you if left empty" />
                <span className="text-xs text-text-muted">Your own reference for this customer. Firsty allows each one once.</span>
              </label>
              <label className="block text-sm">
                <span className="text-text-secondary">Note (optional)</span>
                <input className="input w-full mt-1" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} autoComplete="off" />
              </label>
            </div>

            <fieldset>
              <legend className="text-sm text-text-secondary mb-2">eSIM type</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {variants.map((v) => (
                  <label key={v.esimVariant} className={`flex items-start gap-3 rounded border p-3 text-sm cursor-pointer ${variant === v.esimVariant ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-dark-border'}`}>
                    <input type="radio" name="esimVariant" className="mt-1" checked={variant === v.esimVariant} onChange={() => { setVariant(v.esimVariant); setPlan(''); setConfirmPaid(false); }} />
                    <span>
                      <span className="text-text-primary font-medium">{v.esimVariant === SANDBOX ? 'Sandbox (free, for testing)' : `${v.name} (real, paid)`}</span>
                      <span className="block text-xs text-text-muted">
                        {v.esimVariant === SANDBOX ? 'Mock eSIM. Cannot be installed on a phone.' : 'Works on a phone. Charged to our balance at the supplier.'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {variants.length === 0 && <p className="text-sm text-text-muted">Firsty lists no eSIM type this page can order.</p>}
            </fieldset>

            {byDestination && (
              <label className="block text-sm">
                <span className="text-text-secondary">Destination</span>
                <select id="firsty-destination" className="input w-full mt-1 min-h-[44px]" value={destination} onChange={(e) => { setDestination(e.target.value); setPlan(''); }}>
                  <option value="">Choose where the customer is travelling</option>
                  <option value={GLOBAL_DESTINATION}>Worldwide (plans covering every country)</option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </select>
                <span className="text-xs text-text-muted">The plan list shows the plans that work there: the country’s own first, then regional ones.</span>
              </label>
            )}

            <label className="block text-sm">
              <span className="text-text-secondary">Plan</span>
              <select id="firsty-plan" className="input w-full mt-1 min-h-[44px]" value={plan} onChange={(e) => setPlan(e.target.value)} disabled={!variant || (byDestination && (!destination || plansLoading || !!plansError))} aria-describedby="firsty-plan-note">
                <option value="">
                  {!variant ? 'Choose the eSIM type first' : byDestination && !destination ? 'Choose the destination first' : plansLoading ? 'Reading the plans…' : `Choose a plan${plans.length > 1 ? ` (${plans.length})` : ''}`}
                </option>
                {plans.map((p) => (
                  <option key={p.planReference} value={p.planReference}>{planLabel(p)}</option>
                ))}
              </select>
              {picked && (
                <span id="firsty-plan-picked" className="mt-2 block rounded border border-dark-border bg-black/20 px-3 py-2 text-sm text-text-primary">
                  {picked.name}
                  <span className="block text-xs text-text-secondary">
                    {[picked.region, picked.allowance, picked.validity && `valid ${picked.validity}`, picked.recurring ? `allowance renews every ${picked.renewal || 'period'}` : 'one-off, does not renew'].filter(Boolean).join(' · ')}
                  </span>
                </span>
              )}
              <span id="firsty-plan-note" className="block text-xs" role="status">
                {isSandbox && data.mode === 'test' && <span className="text-text-muted">Sandbox eSIMs can take only this plan for now.</span>}
                {plansError && <span className="text-red-300">The plans could not be read: {plansError}</span>}
                {!byDestination && variant && plans.length === 0 && <span className="text-amber-300">Firsty lists no plan for this eSIM type.</span>}
                {byDestination && destination && !plansLoading && !plansError && plans.length === 0 && <span className="text-amber-300">There is no plan for this destination.</span>}
                {byDestination && destPlans?.more && <span className="text-amber-300">Firsty has more plans for this destination than are listed here.</span>}
                {plans.some((p) => p.recurring) && <span className="text-text-muted"> A plan marked “renews” gets its data allowance back each period until the plan ends.</span>}
              </span>
            </label>

            {isSandbox && (
              <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200 flex gap-2">
                <FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden="true" /> {SANDBOX_NOTE}
              </p>
            )}
            {chosen?.paid && (
              <label className="flex items-start gap-3 rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-text-primary">
                <input type="checkbox" className="mt-1" checked={confirmPaid} onChange={(e) => setConfirmPaid(e.target.checked)} />
                <span>This is a real eSIM. I understand it is charged to our balance at the supplier.</span>
              </label>
            )}
            {full && <p className="text-sm text-red-300">The test account has reached its eSIM limit. Firsty will refuse new orders.</p>}
            {formError && <p className="text-sm text-red-300" role="alert">{formError}</p>}

            <button type="submit" className="btn-primary flex items-center gap-2" disabled={ordering}>
              {ordering && <FaSpinner className="animate-spin" aria-hidden="true" />} {ordering ? 'Ordering…' : isSandbox ? 'Order sandbox eSIM' : 'Order eSIM'}
            </button>
          </form>
        )}

        {handoverFor && (
          <div ref={handoverRef} className="card-cyber p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="heading-md">Hand over to the customer</h2>
              <button type="button" className="btn-secondary text-xs px-3 py-1" onClick={() => { setHandoverFor(''); setHandover(null); }}>Close</button>
            </div>
            {!handover && !handoverError && <p className="text-sm text-text-secondary"><FaSpinner className="inline animate-spin mr-2" aria-hidden="true" />Reading the eSIM…</p>}
            {handoverError && <p className="text-sm text-red-300" role="alert">{handoverError}</p>}
            {handover && (
              <>
                <p className="text-sm text-text-secondary">
                  <span className="text-text-primary">{handover.order.customerName}</span>
                  {handover.order.customerEmail ? ` · ${handover.order.customerEmail}` : ''} · {handover.order.planName || handover.order.planReference}
                </p>
                {handover.sandbox && (
                  <p className="rounded border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200 flex gap-2">
                    <FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{SANDBOX_NOTE} The code below is mock data: do not send it to a customer.</span>
                  </p>
                )}
                <div className="rounded border border-dark-border p-4 space-y-3">
                  <label className="block text-sm">
                    <span className="text-text-secondary">Email it to the customer</span>
                    <input id="firsty-email-to" className="input w-full mt-1 min-h-[44px]" type="email" inputMode="email" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} maxLength={200} autoComplete="off" placeholder="customer@example.com" />
                    <span className="text-xs text-text-muted">
                      The email has install buttons for iPhone and Android, the QR code as a picture, the manual details and a link to the customer’s own install page.
                      {handover.order.emailedAt ? ` Last sent ${when(handover.order.emailedAt)}.` : ''}
                    </span>
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" className="btn-primary flex items-center gap-2 min-h-[44px] sm:min-h-0" onClick={sendEmail} disabled={emailBusy || handover.sandbox || !emailTo.trim()}>
                      {emailBusy ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaEnvelope aria-hidden="true" />} {emailBusy ? 'Sending…' : handover.order.emailedAt ? 'Send again' : 'Send email'}
                    </button>
                    {handover.sandbox && <span className="text-xs text-amber-300">A sandbox eSIM is mock data, so it is not emailed.</span>}
                    {emailMsg && <span className={`text-sm ${emailMsg.ok ? 'text-emerald-300' : 'text-red-300'}`} role={emailMsg.ok ? 'status' : 'alert'}>{emailMsg.text}</span>}
                  </div>
                  {handover.installPageUrl && !handover.sandbox && <CopyField label="Customer’s install page (private link)" value={handover.installPageUrl} hint="Anyone with this link can install the eSIM. Send it only to the customer." />}
                </div>
                <div className="grid gap-5 md:grid-cols-[auto_1fr]">
                  <div>
                    {handover.qrDataUrl
                      ? /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={handover.qrDataUrl} alt="QR code that installs the eSIM" width={220} height={220} className="rounded bg-white p-1" />
                      : <div className="w-[220px] h-[220px] rounded border border-dark-border flex items-center justify-center text-text-muted text-sm">No code</div>}
                    <p className="text-xs text-text-muted mt-2 max-w-[220px]">Scan from a second screen: a phone cannot scan its own display.</p>
                  </div>
                  <div className="space-y-4 min-w-0">
                    <div>
                      <div className="text-xs text-text-muted mb-1">Install link (iOS 17.4 and Android 10 or later)</div>
                      <div className="flex flex-wrap gap-2">
                        <a href={handover.iosLink || undefined} className="btn-secondary text-xs px-3 py-2 flex items-center gap-1" target="_blank" rel="noreferrer">iPhone link <FaExternalLinkAlt aria-hidden="true" /></a>
                        <a href={handover.androidLink || undefined} className="btn-secondary text-xs px-3 py-2 flex items-center gap-1" target="_blank" rel="noreferrer">Android link <FaExternalLinkAlt aria-hidden="true" /></a>
                      </div>
                    </div>
                    <CopyField label="SM-DP+ address (manual install)" value={handover.smdpAddress} />
                    <CopyField label="Activation code (manual install)" value={handover.matchingId} hint="The phone’s form calls this field Activation Code." />
                    <CopyField label="Full code (what the QR holds)" value={handover.activationCode} />
                    <CopyField label="iPhone install link" value={handover.iosLink} />
                    <CopyField label="Android install link" value={handover.androidLink} />
                  </div>
                </div>
                <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  <div><dt className="inline text-text-muted">eSIM status: </dt><dd className="inline text-text-primary">{[handover.status, handover.lifecycleStatus].filter(Boolean).join(' · ') || 'unknown'}</dd></div>
                  <div><dt className="inline text-text-muted">ICCID: </dt><dd className="inline text-text-primary break-all">{handover.iccid || 'unknown'}</dd></div>
                  {handover.packages.map((p) => (
                    <div key={p.packageReference} className="sm:col-span-2">
                      <dt className="inline text-text-muted">Package {p.planReference}: </dt>
                      <dd className="inline text-text-primary">{[p.status, p.total && `${p.remaining || p.total} of ${p.total} left`, p.expiresAt && `until ${p.expiresAt.slice(0, 10)}`].filter(Boolean).join(' · ')}</dd>
                    </div>
                  ))}
                  {handover.packages.length === 0 && <div className="sm:col-span-2 text-amber-300">No package on this eSIM yet.</div>}
                </dl>
              </>
            )}
          </div>
        )}

        {data && (
          <div className="space-y-3" id="firsty-orders">
            <h2 className="heading-md">Orders from this page</h2>
            {data.orders.length === 0 && <p className="text-sm text-text-secondary">No orders yet.</p>}
            {data.orders.map((o) => (
              <div key={o.id} className="card-dark p-4 flex flex-wrap items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="text-text-primary font-medium">
                    {o.customerName} <span className="font-normal text-text-muted">· {o.sandbox ? 'Sandbox' : 'Real'}{o.mode === 'live' ? ' · Live' : ''}</span>
                  </div>
                  <div className="text-text-secondary">{o.planName || o.planReference} · {when(o.createdAt)}</div>
                  <div className="text-xs text-text-muted break-all">{[o.customerEmail, `ID ${o.customerRef}`, o.iccid && `ICCID ${o.iccid}`, o.note].filter(Boolean).join(' · ')}</div>
                  <div className={`text-xs mt-1 ${STATUS[o.status]?.cls || ''}`}>
                    {STATUS[o.status]?.label || o.status}
                    <span className="text-text-muted">
                      {[SOURCE[o.source] || o.source, o.emailedAt && 'emailed', o.installedAt && 'installed', o.activatedAt && 'active on a network', o.terminatedAt && 'cancelled'].filter(Boolean).map((x) => ` · ${x}`).join('')}
                    </span>
                  </div>
                  {o.error && <div className="text-xs text-red-300 mt-1">{o.error}</div>}
                </div>
                <div className="flex gap-2">
                  {(o.status === 'ordering' || o.status === 'esim_ordered') && (
                    <button type="button" className="btn-secondary text-xs px-3 py-2 flex items-center gap-1" onClick={() => retry(o.id)} disabled={busyId === o.id}>
                      {busyId === o.id ? <FaSpinner className="animate-spin" aria-hidden="true" /> : <FaRedo aria-hidden="true" />} Try again
                    </button>
                  )}
                  {o.esimReference && (
                    <button type="button" className="btn-secondary text-xs px-3 py-2 flex items-center gap-1" onClick={() => showHandover(o.id)}>
                      <FaQrcode aria-hidden="true" /> Install details
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
