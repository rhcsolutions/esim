'use client';

import { useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';

/** Prices are written by the server. `theirs` follows `providers`; '' where no such plan was found. */
export interface CompareRow { code: string; name: string; href: string; flag: boolean; ours: string; theirs: string[] }

/** Our prices next to other stores', for one amount of data at a time. */
export default function PriceCompare({ sizes, providers, note }: { sizes: { size: string; rows: CompareRow[] }[]; providers: string[]; note: string }) {
  const { t } = useLocale();
  const [at, setAt] = useState(Math.min(2, sizes.length - 1));
  return (
    <>
      {sizes.length > 1 && (
        <div className="rh-tabs" role="group" aria-label={t('Plan')}>
          {sizes.map((s, i) => <button key={s.size} type="button" aria-pressed={i === at} onClick={() => setAt(i)}><bdi className="rh-ltr">{s.size}</bdi></button>)}
        </div>
      )}
      <div className="rh-table" tabIndex={0} role="region" aria-label={t('Our prices next to other travel eSIMs')}>
        <table>
          <thead>
            <tr><th scope="col">{t('Destination')}</th><th scope="col" className="ours">{t('Our price')}</th>{providers.map((p) => <th key={p} scope="col"><bdi>{p}</bdi></th>)}</tr>
          </thead>
          <tbody>
            {sizes[at].rows.map((r) => (
              <tr key={r.code}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <th scope="row"><a href={r.href}>{r.flag && <img src={`/flags/${r.code}.svg`} alt="" width={24} height={16} loading="lazy" />}{r.name}</a></th>
                <td className="ours"><bdi className="rh-ltr">{r.ours}</bdi></td>
                {r.theirs.map((x, i) => <td key={providers[i]}><bdi className="rh-ltr">{x || '–'}</bdi></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="rh-fine">{note}</p>
    </>
  );
}
