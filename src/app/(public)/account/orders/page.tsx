import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import AccountFrame from '@/components/AccountFrame';
import SoldHead from '@/components/SoldHead';
import { currentCustomer } from '@/lib/customers';
import { dataSize, placeNamer } from '@/lib/destinations';
import { money } from '@/lib/firsty/money';
import { paymentsOfEmail } from '@/lib/firsty/store';
import { getLocale, getTranslator } from '@/lib/i18n';

/** What the customer paid for. What a company paid for its workers is listed without the price. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Orders | eSIM Heimman', robots: { index: false, follow: false } };

export default async function OrdersPage() {
  const me = await currentCustomer();
  if (!me) redirect('/account/login');
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const nameOf = placeNamer(locale, t);
  const orders = paymentsOfEmail(me.email);

  return (
    <AccountFrame me={me} active="/account/orders" title={t('Orders')} t={t}>
      {!orders.length && <p>{t('You have no orders yet.')}</p>}
      <ul className="rh-stack">
        {orders.map((p) => {
          const size = dataSize(p.megabytes);
          const state = p.status === 'refunded' ? 'Refunded' : p.status === 'paid' ? 'Being prepared' : p.byCompany ? 'Paid by your company' : 'Paid';
          return (
            <li key={p.id} className="rh-card rh-item">
              <SoldHead
                code={p.destination}
                title={nameOf(p.destination)}
                line={[size && <bdi key="s" className="rh-ltr">{size}</bdi>, size && ' · ', new Date(p.paidAt || p.createdAt).toLocaleDateString(locale, { dateStyle: 'medium' }), ' · ', t(state)]}
                end={!p.byCompany && <b className="rh-ltr">{money(p.amount, p.currency, locale)}</b>}
              />
            </li>
          );
        })}
      </ul>
    </AccountFrame>
  );
}
