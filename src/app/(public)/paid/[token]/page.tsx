import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getLocale, getTranslator } from '@/lib/i18n';
import BuySteps from '@/components/BuySteps';
import { checkRevolut, purchaseForBuyer } from '@/lib/firsty/payments';

/**
 * Where the payment page sends the buyer. It waits for the provider's
 * confirmation and the eSIM order, then opens the private install page.
 * Its strings are listed in src/lib/i18n/ui-strings.json.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your eSIM order | eSIM Heimman',
  robots: { index: false, follow: false },
};

export default async function PaidPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslator(await getLocale());
  let p = purchaseForBuyer(token);
  if (p?.ask) {
    await checkRevolut(p.ask).catch(() => null);
    p = purchaseForBuyer(token);
  }
  if (p?.state === 'ready') redirect(p.extended ? `/account/plan/${p.extended}?added=1` : `/i/${p.installToken}`);
  const waiting = p?.state === 'confirming' || p?.state === 'preparing';

  return (
    <section className="rh-page">
      {/* While waiting, the page asks again every few seconds. */}
      {waiting && <meta httpEquiv="refresh" content="4" />}
      <div className="rh-wrap" role="status" aria-live="polite">
        {waiting && !p?.extended && <BuySteps now={p?.state === 'confirming' ? 4 : 5} t={t} />}
        {!p && (
          <>
            <h1>{t('Link not recognised')}</h1>
            <p className="rh-lead">{t('This link does not match an order. Check the link, or contact us.')}</p>
          </>
        )}
        {p?.state === 'confirming' && (
          <>
            <h1 className="rh-gap">{t('Confirming your payment…')}</h1>
            <p className="rh-lead">{t('This takes a few seconds. Keep this page open.')}</p>
          </>
        )}
        {p?.state === 'preparing' && (
          <>
            <h1 className="rh-gap">{t('Payment received')}</h1>
            <p className="rh-lead">{p.extended ? t('Your plan is being added to your eSIM.') : t('Your eSIM is being prepared. This page opens it when it is ready, and we email it to you as well.')}</p>
            <p className="rh-fine rh-ltr">{p.email}</p>
          </>
        )}
        {p?.state === 'unpaid' && (
          <>
            <h1>{t('The payment was not completed')}</h1>
            <p className="rh-lead">{t('No money was taken. You can start again whenever you like.')}</p>
            <p className="rh-gap"><Link className="rh-btn rh-btn-pri" href="/">{t('Back to the eSIM page')}</Link></p>
          </>
        )}
        {p?.state === 'refunded' && (
          <>
            <h1>{t('This payment was refunded')}</h1>
            <p className="rh-lead">{t('If you have a question about it, contact us.')}</p>
          </>
        )}
      </div>
    </section>
  );
}
