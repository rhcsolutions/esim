import { usageOf, type FirstyOrder } from '@/lib/firsty';
import { getTranslator } from '@/lib/i18n';

/** The plans on an eSIM with the data left on each, read from Firsty. */
export default async function EsimUsage({ order, locale }: { order: FirstyOrder; locale: string }) {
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
