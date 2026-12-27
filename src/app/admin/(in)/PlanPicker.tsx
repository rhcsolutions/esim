'use client';

import { useEffect, useMemo, useState } from 'react';
import { COUNTRY_CODES, GLOBAL_DESTINATION } from '@/lib/firsty/countries';

// Choosing an eSIM type and one of its plans, for the gift-code and request
// cards. A real eSIM type has thousands of plans, so they are read for one
// destination at a time (the same rule as the order form).

export interface PickVariant { esimVariant: string; name: string; description: string; paid: boolean; byDestination: boolean }
export interface PickPlan { planReference: string; name: string; type: string; region: string; allowance: string; validity: string; recurring: boolean; renewal: string; cost?: number }
export interface Pick { variant: string; plan: string; paid: boolean; sandbox: boolean; planName: string; byDestination: boolean }

export const EMPTY_PICK: Pick = { variant: '', plan: '', paid: false, sandbox: false, planName: '', byDestination: false };

const label = (p: PickPlan) =>
  [p.name, p.region, p.allowance, p.validity, p.recurring ? `renews every ${p.renewal || 'period'}` : '', p.cost ? `costs $${(p.cost / 100).toFixed(2)}` : '']
    .filter((x, i, a) => x && a.indexOf(x) === i)
    .join(' · ');

export default function PlanPicker({
  id,
  variants,
  staticPlans,
  initialDestination = '',
  onChange,
  onDestination,
}: {
  id: string;
  variants: PickVariant[];
  staticPlans: Record<string, PickPlan[]>;
  /** Where the visitor said they are travelling, to start from. */
  initialDestination?: string;
  onChange: (pick: Pick) => void;
  /** Told the destination whenever it changes (the price list files a plan under it). */
  onDestination?: (destination: string) => void;
}) {
  const [variant, setVariant] = useState('');
  const [destination, setDestination] = useState(initialDestination);
  const [plan, setPlan] = useState('');
  const [loaded, setLoaded] = useState<{ plans: PickPlan[]; more: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const chosen = variants.find((v) => v.esimVariant === variant);
  const byDestination = !!chosen?.byDestination;
  const plans = useMemo(() => (byDestination ? loaded?.plans || [] : (variant && staticPlans[variant]) || []), [byDestination, loaded, variant, staticPlans]);

  const countries = useMemo(() => {
    let nameOf = (code: string) => code;
    try {
      const names = new Intl.DisplayNames(['en'], { type: 'region' });
      nameOf = (code) => names.of(code) || code;
    } catch { /* older browser: codes only */ }
    return COUNTRY_CODES.map((code) => ({ code, name: nameOf(code) })).sort((a, b) => a.name.localeCompare(b.name));
  }, []);

  // The type is chosen for the user only when Firsty lists a single one.
  useEffect(() => {
    if (variant && !variants.some((v) => v.esimVariant === variant)) setVariant('');
    if (!variant && variants.length === 1) setVariant(variants[0].esimVariant);
  }, [variants, variant]);

  useEffect(() => {
    if (!byDestination || !destination) {
      setLoaded(null);
      setError('');
      setLoading(false);
      return;
    }
    let stale = false;
    setLoaded(null);
    setError('');
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/admin/firsty/plans?variant=${encodeURIComponent(variant)}&destination=${encodeURIComponent(destination)}`, { credentials: 'include', cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j?.error || (res.status === 401 ? 'Your session has ended. Sign in again.' : `HTTP ${res.status}`));
        if (!stale) setLoaded({ plans: Array.isArray(j.plans) ? j.plans : [], more: !!j.more });
      } catch (e: any) {
        if (!stale) setError(e?.message || 'The plans could not be read');
      } finally {
        if (!stale) setLoading(false);
      }
    })();
    return () => { stale = true; };
  }, [byDestination, variant, destination]);

  useEffect(() => {
    if (plan && !plans.some((p) => p.planReference === plan)) setPlan('');
    if (!plan && plans.length === 1) setPlan(plans[0].planReference);
  }, [plans, plan]);

  useEffect(() => {
    if (byDestination) onDestination?.(destination);
    // onDestination is a state setter of the card that owns this picker.
  }, [byDestination, destination]);

  const picked = plans.find((p) => p.planReference === plan);
  useEffect(() => {
    onChange({ variant, plan: picked ? plan : '', paid: !!chosen?.paid, sandbox: variant === 'sandbox', planName: picked?.name || '', byDestination });
    // onChange is a state setter of the card that owns this picker.
  }, [variant, plan, picked, chosen]);

  return (
    <div className="space-y-3">
      {variants.length > 1 && (
        <label className="block text-sm">
          <span className="text-text-secondary">eSIM type</span>
          <select id={`${id}-variant`} className="input w-full mt-1 min-h-[44px]" value={variant} onChange={(e) => { setVariant(e.target.value); setPlan(''); }}>
            <option value="">Choose the eSIM type</option>
            {variants.map((v) => (
              <option key={v.esimVariant} value={v.esimVariant}>{v.esimVariant === 'sandbox' ? 'Sandbox (free, cannot be installed on a phone)' : `${v.name} (real, paid)`}</option>
            ))}
          </select>
        </label>
      )}
      {variants.length === 1 && chosen && (
        <p className="text-sm text-text-secondary">
          eSIM type: <span className="text-text-primary">{chosen.esimVariant === 'sandbox' ? 'Sandbox (free, cannot be installed on a phone)' : `${chosen.name} (real, paid)`}</span>
        </p>
      )}
      {byDestination && (
        <label className="block text-sm">
          <span className="text-text-secondary">Destination</span>
          <select id={`${id}-destination`} className="input w-full mt-1 min-h-[44px]" value={destination} onChange={(e) => { setDestination(e.target.value); setPlan(''); }}>
            <option value="">Choose the destination</option>
            <option value={GLOBAL_DESTINATION}>Worldwide (plans covering every country)</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-sm">
        <span className="text-text-secondary">Plan</span>
        <select id={`${id}-plan`} className="input w-full mt-1 min-h-[44px]" value={plan} onChange={(e) => setPlan(e.target.value)} disabled={!variant || (byDestination && (!destination || loading || !!error))}>
          <option value="">
            {!variant ? 'Choose the eSIM type first' : byDestination && !destination ? 'Choose the destination first' : loading ? 'Reading the plans…' : `Choose a plan${plans.length > 1 ? ` (${plans.length})` : ''}`}
          </option>
          {plans.map((p) => (
            <option key={p.planReference} value={p.planReference}>{label(p)}</option>
          ))}
        </select>
        {picked && (
          <span id={`${id}-picked`} className="mt-2 block rounded border border-dark-border bg-black/20 px-3 py-2 text-sm text-text-primary">
            {picked.name}
            <span className="block text-xs text-text-secondary">
              {[picked.region, picked.allowance, picked.validity && `valid ${picked.validity}`, picked.recurring ? `allowance renews every ${picked.renewal || 'period'}` : 'one-off, does not renew', picked.cost ? `costs us $${(picked.cost / 100).toFixed(2)}` : ''].filter(Boolean).join(' · ')}
            </span>
          </span>
        )}
        <span className="block text-xs" role="status">
          {error && <span className="text-red-300">The plans could not be read: {error}</span>}
          {!byDestination && variant && plans.length === 0 && <span className="text-amber-300">Firsty lists no plan for this eSIM type.</span>}
          {byDestination && destination && !loading && !error && plans.length === 0 && <span className="text-amber-300">There is no plan for this destination.</span>}
          {byDestination && loaded?.more && <span className="text-amber-300">Firsty has more plans for this destination than are listed here.</span>}
        </span>
      </label>
    </div>
  );
}
