import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { CancelEsim } from '@/components/AccountForms';
import AccountFrame from '@/components/AccountFrame';
import EsimUsage from '@/components/EsimUsage';
import { BuyForm, type Plan } from '@/components/StoreForm';
import { canBuy, currentCustomer, termsDue } from '@/lib/customers';
import { dataSize, placeOfSlug, placePath } from '@/lib/destinations';
import { addableTo } from '@/lib/firsty';
import { cancellable, extendable, payLogosFor } from '@/lib/firsty/payments';
import { ensureInstallToken, esimsOfEmail, getOffer } from '@/lib/firsty/store';
import { money } from '@/lib/firsty/money';
import { getLocale, getTranslator } from '@/lib/i18n';
import { getSecret } from '@/lib/settings';
import { getCurrency } from '@/lib/store-settings';
import { storefront } from '@/lib/storefront';

/**
 * One eSIM of the customer: extend it with another plan, for the same place or
 * another one, or ask to cancel it. Firsty adds plans to an eSIM but cannot swap
 * one: changing a plan means adding the new one, or cancelling before installing.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Extend, change or cancel | eSIM Heimman', robots: { index: false, follow: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ to?: string | string[]; added?: string }> };

export default async function PlanPage({ params, searchParams }: Props) {
  const me = await currentCustomer();
  if (!me) redirect('/account/login');
  const { id } = await params;
  const order = esimsOfEmail(me.email).find((o) => o.id === id);
  if (!order) notFound();
  const sp = await searchParams;
  const locale = await getLocale();
  const t = await getTranslator(locale);
  const currency = await getCurrency();
  const { offers, ways, places, nameOf } = storefront(currency, locale, t);

  const open = !!extendable(id, me);
  const addable = open && ways.length ? await addableTo(order).catch(() => null) : null;
  const fits = addable ? offers.filter((o) => { const x = getOffer(o.id); return !!x && addable(x); }) : [];
  const to = placeOfSlug(String(sp.to || '')) || order.destination;
  const choices = places.filter((p) => fits.some((o) => o.destination === p.code));
  const plans: Plan[] = fits.filter((o) => o.destination === to).map((o) => ({ id: o.id, size: dataSize(o.megabytes) || o.name, valid: o.days ? t('Valid for {days} days').replace('{days}', String(o.days)) : '', price: money(o.amount, currency, locale), amount: o.amount }));
  const mayCancel = open && order.cancelState === '' && cancellable(order).length > 0;
  const title = order.destination ? nameOf(order.destination) : order.planName;

  return (
    <AccountFrame me={me} active="/account" title={`eSIM ${title}`} t={t}>
      <div className="rh-set rh-stack">
        <section className="rh-card">
          {sp.added && <p role="status"><strong>{t('Your plan was added. There is nothing to install again.')}</strong></p>}
          <h2>{t('On this eSIM now')}</h2>
          {order.cancelState === 'done' ? <p>{t('This eSIM was cancelled.')}</p>
            : order.terminatedAt ? <p>{t('This eSIM has ended.')}</p>
            : order.cancelState === 'asked' ? <p role="status">{t('You asked to cancel this eSIM. Do not install it. We will answer by email.')}</p>
            : order.status !== 'complete' ? <p>{t('Being prepared')}</p>
            : <><EsimUsage order={order} locale={locale} /><p className="rh-gap"><a className="rh-btn rh-btn-ghost" href={`/i/${ensureInstallToken(id)}`}>{order.installedAt ? t('Details') : t('Install')}</a></p></>}
          {order.cancelState === 'declined' && <p>{t('We could not cancel this eSIM. It stays yours and keeps working.')}</p>}
        </section>
        {open && (
          <section className="rh-card">
            <h2>{t('Extend or change the plan')}</h2>
            <p>{t('Choose more data for the same place, or a plan for another one. It is added to this eSIM: nothing to install again, and what is left of your current plan stays.')}</p>
            {choices.length > 0 ? (
              <>
                <form className="rh-row rh-pick" method="get">
                  <div className="rh-field">
                    <label htmlFor="plan-to">{t('Destination')}</label>
                    <select id="plan-to" name="to" defaultValue={choices.some((p) => p.code === to) ? placePath(to).slice(6) : ''}>
                      <option value="" disabled>{t('Choose a destination')}</option>
                      {choices.map((p) => <option key={p.code} value={placePath(p.code).slice(6)}>{p.name}</option>)}
                    </select>
                  </div>
                  <button type="submit" className="rh-btn rh-btn-ghost">{t('Show plans')}</button>
                </form>
                {plans.length > 0 && <BuyForm key={to} plans={plans} ways={ways} currency={currency} destination={to} siteKey={getSecret('TURNSTILE_SITE_KEY')} me={canBuy(me) ? { name: me.name, email: me.email } : undefined} signedIn newTerms={termsDue(me)} here={`/account/plan/${id}`} extend={id} logos={payLogosFor([currency], ways)} payLabel={t('Ways to pay')} />}
              </>
            ) : <p>{t('No plan can be added to this eSIM right now.')}</p>}
          </section>
        )}
        {open && (
          <section className="rh-card">
            <h2>{t('Cancel this eSIM')}</h2>
            {mayCancel ? <CancelEsim id={id} /> : <p>{t('This eSIM cannot be cancelled here: it is installed or in use, or you did not pay for it in the store.')} <a href={`/contacts?esim=${id}`}>{t('Contact')}</a></p>}
          </section>
        )}
      </div>
    </AccountFrame>
  );
}
