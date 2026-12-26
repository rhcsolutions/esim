'use client';

import { useMemo, useRef, useState } from 'react';
import { FaCheckCircle, FaExclamationTriangle } from 'react-icons/fa';
import CloudflareTurnstile, { type CloudflareTurnstileHandle } from '@/components/Turnstile';
import { useLocale } from '@/components/LocaleProvider';
import { COUNTRY_CODES, GLOBAL_DESTINATION } from '@/lib/firsty/countries';

// The public eSIM form: use a gift code (the eSIM is ordered and emailed at
// once), or ask for an eSIM and wait for approval. Every string shown here is
// listed in i18n/strings.json and translated in i18n/<language>.json.

type Kind = 'gift' | 'request' | 'buy';
type Field = 'name' | 'email' | 'code' | 'destination' | 'offer';
export interface EsimOffer { id: string; destination: string; name: string; summary: string; price: string }

/** A destination with a plan on sale, named by the server so the first render matches the browser's. */
export interface EsimPlace { code: string; name: string }

export default function EsimRegister({ initialCode = '', offers = [], places = [], turnstileSiteKey }: { initialCode?: string; offers?: EsimOffer[]; places?: EsimPlace[]; turnstileSiteKey: string }) {
  const { t, locale } = useLocale();
  // Someone who arrives with a code uses it; otherwise buying comes first when plans are on sale.
  const [kind, setKind] = useState<Kind>(initialCode || offers.length === 0 ? 'gift' : 'buy');
  const [buyPlace, setBuyPlace] = useState('');
  const [offerId, setOfferId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState(initialCode);
  const [destination, setDestination] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [token, setToken] = useState<string | null>(null);
  const [verifyIssue, setVerifyIssue] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<{ message: string; installUrl?: string } | null>(null);
  const turnstileRef = useRef<CloudflareTurnstileHandle>(null);
  const refs = { name: useRef<HTMLInputElement>(null), email: useRef<HTMLInputElement>(null), code: useRef<HTMLInputElement>(null), destination: useRef<HTMLSelectElement>(null), offer: useRef<HTMLSelectElement>(null) };

  // The full list is only shown after the visitor picks "Request an eSIM", so it is
  // never part of the server's markup (the server and the browser name some countries differently).
  const countries = useMemo(() => {
    let nameOf = (c: string) => c;
    try {
      const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' });
      nameOf = (c) => names.of(c) || c;
    } catch { /* older browser: codes only */ }
    return COUNTRY_CODES.map((c) => ({ code: c, name: nameOf(c) })).sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [locale]);

  const chosenOffer = offers.find((o) => o.id === offerId);

  const validate = (): Partial<Record<Field, string>> => {
    const e: Partial<Record<Field, string>> = {};
    if (!name.trim()) e.name = t('Enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = t('That email address does not look right.');
    if (kind === 'gift' && code.replace(/[^A-Za-z0-9]/g, '').length < 6) e.code = t('Enter your gift code.');
    if (kind === 'request' && !destination) e.destination = t('Choose where you are travelling.');
    if (kind === 'buy' && !offerId) e.offer = t('Choose a plan.');
    return e;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const found = validate();
    setErrors(found);
    const first = (['offer', 'name', 'email', 'code', 'destination'] as Field[]).find((f) => found[f]);
    if (first) {
      refs[first].current?.focus();
      return;
    }
    if (!token) return; // the button is off until the verification passes
    setStatus('submitting');
    setResult(null);
    try {
      const res = await fetch('/api/esim/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          kind === 'gift'
            ? { kind, name, email, code, website, turnstileToken: token }
            : kind === 'buy'
              ? { kind, name, email, offerId, website, turnstileToken: token }
              : { kind, name, email, destination, message, website, turnstileToken: token },
        ),
      });
      const j = await res.json().catch(() => ({}));
      const text = typeof j?.message === 'string' && j.message ? t(j.message) : t('Something went wrong. Please try again, or contact us.');
      setResult({ message: text, installUrl: typeof j?.installUrl === 'string' ? j.installUrl : undefined });
      setStatus(res.ok && j?.ok ? 'done' : 'error');
      // The install page is on this site: follow its path only, whatever host the answer names.
      const installPath = typeof j?.installUrl === 'string' ? new URL(j.installUrl, window.location.origin).pathname : '';
      if (res.ok && installPath.startsWith('/i/')) window.location.assign(installPath);
      // Card payment continues on Stripe's own page.
      if (res.ok && typeof j?.checkoutUrl === 'string' && j.checkoutUrl.startsWith('https://checkout.stripe.com/')) window.location.assign(j.checkoutUrl);
    } catch {
      setResult({ message: t('Something went wrong. Please try again, or contact us.') });
      setStatus('error');
    } finally {
      // Tokens are single use: every outcome needs a fresh one.
      setToken(null);
      turnstileRef.current?.reset();
    }
  };

  const submitting = status === 'submitting';
  const waiting = !token && !submitting;
  const props = (f: Field) => ({ 'aria-invalid': errors[f] ? true : undefined, 'aria-describedby': errors[f] ? `es-${f}-err` : undefined });
  const err = (f: Field) =>
    errors[f] ? (
      <p id={`es-${f}-err`} className="rh-field-err">
        <FaExclamationTriangle aria-hidden="true" /> {errors[f]}
      </p>
    ) : null;

  if (status === 'done' && result) {
    return (
      <div className="rh-form rh-esim-form" role="status" aria-live="polite">
        <div className="rh-form-msg ok">
          <FaCheckCircle aria-hidden="true" />
          <span>{result.message}</span>
        </div>
        {result.installUrl && (
          <p style={{ marginTop: 16 }}>
            <a className="rh-btn rh-btn-pri" href={result.installUrl}>{t('Open my install page')}</a>
          </p>
        )}
      </div>
    );
  }

  return (
    <form className="rh-form rh-esim-form" onSubmit={submit} noValidate>
      <fieldset className="rh-esim-kind">
        <legend>{t('How would you like to get your eSIM?')}</legend>
        {offers.length > 0 && (
          <label className={kind === 'buy' ? 'on' : ''}>
            <input type="radio" name="kind" checked={kind === 'buy'} onChange={() => { setKind('buy'); setErrors({}); }} />
            <span>{t('Buy an eSIM')}</span>
          </label>
        )}
        <label className={kind === 'gift' ? 'on' : ''}>
          <input type="radio" name="kind" checked={kind === 'gift'} onChange={() => { setKind('gift'); setErrors({}); }} />
          <span>{t('I have a gift code')}</span>
        </label>
        <label className={kind === 'request' ? 'on' : ''}>
          <input type="radio" name="kind" checked={kind === 'request'} onChange={() => { setKind('request'); setErrors({}); }} />
          <span>{t('Request an eSIM')}</span>
        </label>
      </fieldset>

      {kind === 'buy' && (
        <>
          <div className="rh-field">
            <label htmlFor="es-buy-place">{t('Where are you travelling?')} <span aria-hidden="true">*</span></label>
            <select id="es-buy-place" value={buyPlace} onChange={(e) => { setBuyPlace(e.target.value); setOfferId(''); }}>
              <option value="">{t('Choose a country')}</option>
              {places.map((p) => (
                <option key={p.code} value={p.code}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="rh-field">
            <label htmlFor="es-offer">{t('Plan')} <span aria-hidden="true">*</span></label>
            <select id="es-offer" ref={refs.offer} required value={offerId} onChange={(e) => setOfferId(e.target.value)} disabled={!buyPlace} {...props('offer')}>
              <option value="">{buyPlace ? t('Choose a plan') : t('Choose a country first')}</option>
              {offers.filter((o) => o.destination === buyPlace).map((o) => (
                <option key={o.id} value={o.id}>{`${o.name} · ${o.price}`}</option>
              ))}
            </select>
            {chosenOffer && (
              <p id="es-offer-picked" className="rh-esim-offer">
                <strong>{chosenOffer.name}</strong>
                <span>{chosenOffer.summary}</span>
                <span className="rh-esim-price rh-ltr">{chosenOffer.price}</span>
              </p>
            )}
            {err('offer')}
          </div>
        </>
      )}

      <div className="rh-field-row">
        <div className="rh-field">
          <label htmlFor="es-name">{t('Full name')} <span aria-hidden="true">*</span></label>
          <input id="es-name" ref={refs.name} type="text" required autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} {...props('name')} />
          {err('name')}
        </div>
        <div className="rh-field">
          <label htmlFor="es-email">{t('Email')} <span aria-hidden="true">*</span></label>
          <input id="es-email" ref={refs.email} type="email" required autoComplete="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} {...props('email')} />
          {err('email')}
        </div>
      </div>

      {kind === 'gift' && (
        <div className="rh-field">
          <label htmlFor="es-code">{t('Gift code')} <span aria-hidden="true">*</span></label>
          <input id="es-code" ref={refs.code} className="rh-ltr-input" type="text" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={24} placeholder="XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} {...props('code')} />
          {err('code')}
        </div>
      )}
      {kind === 'request' && (
        <>
          <div className="rh-field">
            <label htmlFor="es-destination">{t('Where are you travelling?')} <span aria-hidden="true">*</span></label>
            <select id="es-destination" ref={refs.destination} required value={destination} onChange={(e) => setDestination(e.target.value)} {...props('destination')}>
              <option value="">{t('Choose a country')}</option>
              <option value={GLOBAL_DESTINATION}>{t('Several countries or worldwide')}</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
            {err('destination')}
          </div>
          <div className="rh-field">
            <label htmlFor="es-message">{t('Dates and how much data you need (optional)')}</label>
            <textarea id="es-message" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>
        </>
      )}

      {/* Honeypot: hidden from people, filled by bots. */}
      <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }}>
        <label htmlFor="es-website">Website</label>
        <input id="es-website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <div className="rh-field rh-turnstile">
        <CloudflareTurnstile
          siteKey={turnstileSiteKey}
          ref={turnstileRef}
          onVerify={(tk) => { setToken(tk); setVerifyIssue(null); }}
          onError={() => { setToken(null); setVerifyIssue(t('Security verification failed. Please try again.')); }}
          onExpire={() => setToken(null)}
          theme="dark"
        />
      </div>

      <button type="submit" className="rh-btn rh-btn-pri rh-submit" disabled={submitting || !token} aria-describedby={waiting ? 'es-verify-hint' : undefined}>
        {submitting ? (kind === 'buy' ? t('Opening the payment page…') : t('Preparing your eSIM…')) : kind === 'gift' ? t('Get my eSIM') : kind === 'buy' ? t('Continue to payment') : t('Send request')}
      </button>
      {waiting && (
        <p id="es-verify-hint" className="rh-submit-hint">{verifyIssue || t('Complete the verification to continue')}</p>
      )}

      <div role="alert">
        {status === 'error' && result && (
          <div className="rh-form-msg err">
            <FaExclamationTriangle aria-hidden="true" />
            <span>{result.message}</span>
          </div>
        )}
      </div>

      <p className="rh-form-note">
        {kind === 'gift' ? t('Your eSIM is emailed to you and shown on the next page.') : kind === 'buy' ? t('You pay on Stripe’s secure page. Your eSIM is emailed to you right after the payment.') : t('Nothing is charged. We email your eSIM once the request is approved.')}{' '}
        {t('By submitting this form, you agree to our')} <a href="https://rhcsolutions.com/privacy">{t('privacy policy')}</a>.
      </p>
    </form>
  );
}
