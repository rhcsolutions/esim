import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import AccountFrame from '@/components/AccountFrame';
import EsimUsage from '@/components/EsimUsage';
import SoldHead from '@/components/SoldHead';
import { currentCustomer } from '@/lib/customers';
import { dataSize, placeNamer, placePath } from '@/lib/destinations';
import { client } from '@/lib/firsty';
import { ensureInstallToken, esimsOfEmail } from '@/lib/firsty/store';
import { getLocale, getTranslator } from '@/lib/i18n';

/**
 * The customer's eSIMs: everything ordered for their address, with the data
 * left read from Firsty. The page is shown at once and each eSIM's usage fills
 * in when Firsty answers, so a slow answer holds nothing up.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'My eSIMs | RHC Solutions', robots: { index: false, follow: false } };

/** Firsty is asked about this many; the install page of any other shows its data too. */
const WITH_USAGE = 12;

export default async function MyEsimsPage() {
  const me = await currentCustomer();
  if (!me) redirect('/account/login');
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const nameOf = placeNamer(locale, t);
  const mode = client().describe().mode;
  const all = esimsOfEmail(me.email).filter((o) => o.mode === mode);
  const asked = new Set(all.filter((o) => o.status === 'complete' && !o.terminatedAt).slice(0, WITH_USAGE).map((o) => o.id));

  const card = (o: (typeof all)[number]) => {
    const ready = o.status === 'complete';
    const state = o.cancelState === 'done' ? 'Cancelled' : o.terminatedAt ? 'Ended' : o.cancelState === 'asked' ? 'Cancellation asked' : !ready ? 'Being prepared' : o.activatedAt ? 'In use' : o.installedAt ? 'Installed' : 'Ready to install';
    const size = dataSize(o.megabytes);
    return (
      <li key={o.id} className={`rh-item${o.terminatedAt ? ' past' : ''}`}>
        <SoldHead
          code={o.destination}
          title={o.destination ? nameOf(o.destination) : o.planName || o.planReference}
          line={[size && <bdi key="s" className="rh-ltr">{size}</bdi>, size && ' · ', new Date(o.createdAt).toLocaleDateString(locale, { dateStyle: 'medium' })]}
          end={<span className={`rh-state${ready && !o.terminatedAt ? ' live' : ''}`}>{t(state)}</span>}
        />
        {asked.has(o.id) && <Suspense fallback={<div className="rh-usage"><p>{t('Reading the data left…')}</p></div>}><EsimUsage order={o} locale={locale} /></Suspense>}
        {(ready || o.destination) && (
          <footer>
            {ready && !o.terminatedAt && <a className={`rh-btn ${o.installedAt ? 'rh-btn-ghost' : 'rh-btn-pri'}`} href={`/i/${ensureInstallToken(o.id)}`}>{o.installedAt ? t('Details') : t('Install')}</a>}
            {ready && !o.terminatedAt && <a className="rh-btn rh-btn-ghost" href={`/account/plan/${o.id}`}>{t('Extend, change or cancel')}</a>}
            {o.terminatedAt && o.destination && <a className="rh-btn rh-btn-ghost" href={placePath(o.destination)}>{t('Buy again')}</a>}
          </footer>
        )}
      </li>
    );
  };
  const current = all.filter((o) => !o.terminatedAt);
  const past = all.filter((o) => o.terminatedAt);

  return (
    <AccountFrame me={me} active="/account" title={t('My eSIMs')} t={t}>
      {!all.length && (
        <div className="rh-item">
          <strong>{t('You have no eSIMs yet.')}</strong>
          <span>{t('Every eSIM ordered with your email address appears here.')}</span>
          <footer><a className="rh-btn rh-btn-pri" href="/">{t('Choose a destination')}</a></footer>
        </div>
      )}
      {current.length > 0 && <ul className="rh-acc-list">{current.map(card)}</ul>}
      {past.length > 0 && <><h2 className="rh-past">{t('Past eSIMs')}</h2><ul className="rh-acc-list">{past.map(card)}</ul></>}
    </AccountFrame>
  );
}
