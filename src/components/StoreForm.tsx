'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { FaCheckCircle, FaExclamationTriangle } from 'react-icons/fa';
import CloudflareTurnstile, { type CloudflareTurnstileHandle } from '@/components/Turnstile';
import { useLocale } from '@/components/LocaleProvider';
import PayLogos from '@/components/PayLogos';
import type { PayMethod } from '@/lib/pay-methods';
import { isPaymentPage } from '@/lib/checkout-url';

// The two store forms: buying a plan (or asking for it while online payment is
// off), and a company asking for an offer.

export interface Plan { id: string; size: string; valid: string; price: string; amount: number }
type Outcome = { ok: boolean; text: string } | null;

/** What both forms share: the bot check, sending, and the answer in the visitor's language. */
function useSend(siteKey: string) {
  const { t, locale } = useLocale();
  const router = useRouter();
  const [token, setToken] = useState('');
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const widget = useRef<CloudflareTurnstileHandle>(null);

  // Coming back from the payment page can restore this page as it was left.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => { if (e.persisted) { setBusy(false); setOutcome(null); } };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setOutcome(null);
    let leaving = false;
    try {
      const res = await fetch('/api/esim/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, locale, turnstileToken: token }) });
      const j = await res.json().catch(() => ({}));
      const ok = res.ok && !!j?.ok;
      setOutcome({ ok, text: typeof j?.message === 'string' && j.message ? t(j.message) : t('Something went wrong. Please try again, or contact us.') });
      if (ok && isPaymentPage(j.checkoutUrl)) { leaving = true; window.location.assign(j.checkoutUrl); }
      if (res.status === 409) router.refresh(); // the price moved: show the new one
    } catch {
      setOutcome({ ok: false, text: t('Something went wrong. Please try again, or contact us.') });
    }
    setToken('');
    if (!leaving) { widget.current?.reset(); setBusy(false); }
  };

  const check = (
    <>
      <div className="rh-field rh-turnstile">
        <CloudflareTurnstile siteKey={siteKey} ref={widget} onVerify={(k) => { setToken(k); setIssue(''); }} onError={() => { setToken(''); setIssue(t('Security verification failed. Please try again.')); }} onExpire={() => setToken('')} theme="dark" />
      </div>
    </>
  );
  const hint = !token && !busy ? <p className="rh-submit-hint">{issue || t('Complete the verification to continue')}</p> : null;
  const answer = (
    <div role="alert">
      {outcome && <div className={`rh-form-msg ${outcome.ok ? 'ok' : 'err'}`}>{outcome.ok ? <FaCheckCircle aria-hidden="true" /> : <FaExclamationTriangle aria-hidden="true" />}<span>{outcome.text}</span></div>}
    </div>
  );
  return { t, token, busy, outcome, send, check, hint, answer };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="rh-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <p id={`${id}-err`} className="rh-field-err"><FaExclamationTriangle aria-hidden="true" /> {error}</p>}
    </div>
  );
}
const wrong = (id: string, error?: string) => ({ 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-err` : undefined });
const focusFirst = (form: HTMLFormElement) => setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);

function Trap({ value, set }: { value: string; set: (v: string) => void }) {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', insetInlineStart: '-9999px', width: 1, height: 1, overflow: 'hidden' }}>
      <label>Website <input type="text" tabIndex={-1} autoComplete="off" value={value} onChange={(e) => set(e.target.value)} /></label>
    </div>
  );
}

export function BuyForm({ plans, ways, currency, destination, siteKey, me, logos, payLabel }: { plans: Plan[]; ways: string[]; currency: string; destination: string; siteKey: string; me?: { name: string; email: string }; logos: PayMethod[]; payLabel: string }) {
  const { t, token, busy, outcome, send, check, hint, answer } = useSend(siteKey);
  const [picked, setPicked] = useState(plans[Math.min(2, plans.length - 1)]?.id || '');
  const [way, setWay] = useState(ways[0] || '');
  const [name, setName] = useState(me?.name || '');
  const [email, setEmail] = useState(me?.email || '');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const plan = plans.find((p) => p.id === picked) || plans[0];
  const canPay = ways.length > 0;

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!name.trim()) found.name = t('Enter your name.');
    if (!EMAIL.test(email.trim())) found.email = t('That email address does not look right.');
    setErrors(found);
    if (Object.keys(found).length) return void focusFirst(e.currentTarget);
    if (!token || busy) return;
    send(canPay
      ? { kind: 'buy', name, email, website, offerId: plan.id, provider: way, currency, amount: plan.amount }
      : { kind: 'request', name, email, website, destination, message: `${plan.size}, ${plan.valid}, ${plan.price}` });
  };

  return (
    <form className="rh-buy" onSubmit={submit} noValidate>
      <fieldset className="rh-plans">
        <legend>{t('Choose a plan')}</legend>
        {plans.map((p) => (
          <label key={p.id} className={p.id === plan.id ? 'on' : ''} data-plan={p.size}>
            <input type="radio" name="plan" checked={p.id === plan.id} onChange={() => setPicked(p.id)} />
            <strong className="rh-ltr">{p.size}</strong>
            <span>{p.valid}</span>
            <b className="rh-ltr">{p.price}</b>
          </label>
        ))}
      </fieldset>
      <div className="rh-form rh-esim-form">
        <p className="rh-total"><span><bdi className="rh-ltr">{plan.size}</bdi> · {plan.valid}</span><b className="rh-ltr">{plan.price}</b></p>
        {outcome?.ok && !busy ? answer : (
          <>
            <Field id="buy-name" label={t('Full name')} error={errors.name}><input id="buy-name" type="text" required autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} {...wrong('buy-name', errors.name)} /></Field>
            <Field id="buy-email" label={t('Email')} error={errors.email}><input id="buy-email" type="email" required autoComplete="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} {...wrong('buy-email', errors.email)} /></Field>
            {ways.length > 1 && (
              <fieldset className="rh-esim-kind">
                <legend>{t('Pay with')}</legend>
                {ways.map((w) => <label key={w} className={w === way ? 'on' : ''}><input type="radio" name="way" checked={w === way} onChange={() => setWay(w)} /><span>{w === 'revolut' ? 'Revolut Pay' : t('Card, Apple Pay or Google Pay')}</span></label>)}
              </fieldset>
            )}
            <Trap value={website} set={setWebsite} />
            {check}
            <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={busy || !token}>{busy ? (canPay ? t('Opening the payment page…') : t('Sending…')) : canPay ? t('Continue to payment') : t('Send request')}</button>
            {hint}
            {answer}
            {canPay && <PayLogos methods={logos} label={payLabel} />}
            <p className="rh-form-note">
              {canPay ? t('You pay on the secure page of Stripe or Revolut. Your eSIM is emailed to you right after the payment.') : t('You cannot pay online yet. Send a request and we will reply by email.')}{' '}
              {t('By submitting this form, you agree to our')} <a href="https://rhcsolutions.com/privacy">{t('privacy policy')}</a>.
            </p>
          </>
        )}
      </div>
    </form>
  );
}

export function BusinessForm({ from, siteKey }: { from: number; siteKey: string }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  // The bot check starts only when a company opens the form.
  if (!open) return <button type="button" className="rh-btn rh-btn-pri" onClick={() => setOpen(true)}>{t('Ask for an offer')}</button>;
  return <BusinessFields from={from} siteKey={siteKey} />;
}

function BusinessFields({ from, siteKey }: { from: number; siteKey: string }) {
  const { t, token, busy, outcome, send, check, hint, answer } = useSend(siteKey);
  const [v, setV] = useState({ company: '', name: '', email: '', quantity: String(from), message: '', website: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const put = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!v.company.trim()) found.company = t('Enter your company name.');
    if (!v.name.trim()) found.name = t('Enter your name.');
    if (!EMAIL.test(v.email.trim())) found.email = t('That email address does not look right.');
    if (!/^\d{1,5}$/.test(v.quantity.trim()) || Number(v.quantity) < 1) found.quantity = t('Enter how many eSIMs you need.');
    setErrors(found);
    if (Object.keys(found).length) return void focusFirst(e.currentTarget);
    if (token && !busy) send({ kind: 'business', ...v });
  };

  if (outcome?.ok) return answer;
  return (
    <form className="rh-form rh-esim-form" onSubmit={submit} noValidate>
      <div className="rh-field-row">
        <Field id="biz-company" label={t('Company')} error={errors.company}><input id="biz-company" autoFocus autoComplete="organization" maxLength={120} value={v.company} onChange={put('company')} {...wrong('biz-company', errors.company)} /></Field>
        <Field id="biz-quantity" label={t('How many eSIMs?')} error={errors.quantity}><input id="biz-quantity" inputMode="numeric" maxLength={5} value={v.quantity} onChange={put('quantity')} {...wrong('biz-quantity', errors.quantity)} /></Field>
        <Field id="biz-name" label={t('Full name')} error={errors.name}><input id="biz-name" autoComplete="name" maxLength={120} value={v.name} onChange={put('name')} {...wrong('biz-name', errors.name)} /></Field>
        <Field id="biz-email" label={t('Email')} error={errors.email}><input id="biz-email" type="email" autoComplete="email" maxLength={200} value={v.email} onChange={put('email')} {...wrong('biz-email', errors.email)} /></Field>
      </div>
      <Field id="biz-message" label={t('Countries, dates and how much data (optional)')}><textarea id="biz-message" rows={3} maxLength={900} value={v.message} onChange={put('message')} /></Field>
      <Trap value={v.website} set={(website) => setV({ ...v, website })} />
      {check}
      <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={busy || !token}>{busy ? t('Sending…') : t('Send request')}</button>
      {hint}
      {answer}
      <p className="rh-form-note">{t('By submitting this form, you agree to our')} <a href="https://rhcsolutions.com/privacy">{t('privacy policy')}</a>.</p>
    </form>
  );
}
