'use client';

import { useState } from 'react';
import { MdPublic, MdSearch } from 'react-icons/md';
import { useLocale } from '@/components/LocaleProvider';

/** A destination card. Names and prices are written by the server, so both sides draw the same text. */
export interface Place { code: string; href: string; kind: 'country' | 'region' | 'global'; name: string; also: string; from: string; popular: boolean; flag: boolean }

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// The front of the store: search, then countries, regions and worldwide plans.
export default function StoreBrowse({ places }: { places: Place[] }) {
  const { t } = useLocale();
  const kinds = (['country', 'region', 'global'] as const).filter((k) => places.some((p) => p.kind === k));
  const [kind, setKind] = useState<Place['kind']>(kinds[0]);
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);

  const want = plain(find.trim());
  const found = want ? places.filter((p) => plain(`${p.name} ${p.also} ${p.code}`).includes(want)) : places.filter((p) => p.kind === kind);
  const popular = found.filter((p) => p.popular);
  const short = !want && !all && kind === 'country' && popular.length > 0 && found.length > popular.length;
  const shown = short ? popular : found;
  const label = { country: t('Countries'), region: t('Regions'), global: t('Worldwide') };

  return (
    <div className="rh-browse">
      <div className="rh-find">
      <div className="rh-search">
        <MdSearch aria-hidden="true" />
        <label className="rh-sr" htmlFor="store-find">{t('Where are you travelling?')}</label>
        <input id="store-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Where are you travelling?')} autoComplete="off" enterKeyHint="search" />
      </div>
      {!want && kinds.length > 1 && (
        <div className="rh-tabs" role="group" aria-label={t('Where are you travelling?')}>
          {kinds.map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{label[k]}</button>)}
        </div>
      )}
      </div>
      <h2>{want ? `${t('Destinations')} (${found.length})` : short ? t('Popular destinations') : label[kind]}</h2>
      {shown.length > 0 ? (
        <ul className="rh-places">
          {shown.map((p) => (
            <li key={p.code}>
              <a href={p.href} data-place={p.code}>
                {p.flag
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={`/flags/${p.code}.svg`} alt="" width={42} height={28} loading="lazy" />
                  : <MdPublic aria-hidden="true" />}
                <span><strong>{p.name}</strong><small>{p.from}</small></span>
              </a>
            </li>
          ))}
        </ul>
      ) : <p className="rh-fine" role="status">{t('No destination matches your search.')}</p>}
      {short && <button type="button" className="rh-btn rh-btn-ghost" onClick={() => setAll(true)}>{t('Show all countries')} ({found.length})</button>}
    </div>
  );
}
