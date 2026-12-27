import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import AccountFrame from '@/components/AccountFrame';
import SoldHead from '@/components/SoldHead';
import { currentCustomer } from '@/lib/customers';
import { dataSize, placeNamer } from '@/lib/destinations';
import { client, usageOf } from '@/lib/firsty';
import { ensureInstallToken, esimsOfEmail, type FirstyOrder } from '@/lib/firsty/store';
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

async function Usage({ order, locale }: { order: FirstyOrder; locale: string }) {
  const t = await getTranslator(locale);
  const packages = await usageOf(order).catch(() => null);
  if (!packages) return <div className="rh-usage"><p>{t('The data left could not be read just now.')}</p></div>;
  return packages.filter((p) => p.total || p.expiresAt).map((p) => {
    const ends = Date.parse(p.expiresAt);
    const over = ends < Date.now();
    return (
      <div className="rh-usage" key={p.packageReference}>
        {p.left !== null && <div className="rh-meter" aria-hidden="true"><i style={{ width: `${over ? 0 : Math.round(p.left * 100)}%` }} /></div>}
        <p>
          {p.total && <strong>{t('{left} of {total} left').replace('{left}', p.remaining || p.total).replace('{total}', p.total)}</strong>}
          {ends > 0 && <span>{t(over ? 'Ended on {date}' : 'Valid until {date}').replace('{date}', new Date(ends).toLocaleDateString(locale, { dateStyle: 'medium' }))}</span>}
        </p>
      </div>
    );
  });
}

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
    const state = o.terminatedAt ? 'Ended' : !ready ? 'Being prepared' : o.activatedAt ? 'In use' : o.installedAt ? 'Installed' : 'Ready to install';
    const size = dataSize(o.megabytes);
    return (
      <li key={o.id} className={`rh-item${o.terminatedAt ? ' past' : ''}`}>
        <SoldHead
          code={o.destination}
          title={o.destination ? nameOf(o.destination) : o.planName || o.planReference}
          line={[size && <bdi key="s" className="rh-ltr">{size}</bdi>, size && ' · ', new Date(o.createdAt).toLocaleDateString(locale, { dateStyle: 'medium' })]}
          end={<span className={`rh-state${ready && !o.terminatedAt ? ' live' : ''}`}>{t(state)}</span>}
        />
        {asked.has(o.id) && <Suspense fallback={<div className="rh-usage"><p>{t('Reading the data left…')}</p></div>}><Usage order={o} locale={locale} /></Suspense>}
        {(ready || o.destination) && (
          <footer>
            {ready && !o.terminatedAt && <a className={`rh-btn ${o.installedAt ? 'rh-btn-ghost' : 'rh-btn-pri'}`} href={`/i/${ensureInstallToken(o.id)}`}>{o.installedAt ? t('Details') : t('Install')}</a>}
            {o.destination && <a className="rh-btn rh-btn-ghost" href={`/?to=${encodeURIComponent(o.destination)}`}>{t('Buy again')}</a>}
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
