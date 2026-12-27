import { MdManageAccounts, MdReceiptLong, MdSimCard } from 'react-icons/md';
import TermsForm from '@/components/TermsForm';
import { TERMS_VERSION, termsDue, type Customer } from '@/lib/customers';

/** The frame of the signed-in customer's pages: who is signed in, the menu, and the page. */
export default function AccountFrame({ me, active, title, t, children }: { me: Customer; active: string; title: string; t: (s: string) => string; children: React.ReactNode }) {
  const items = [
    { href: '/account', icon: MdSimCard, label: 'My eSIMs' },
    { href: '/account/orders', icon: MdReceiptLong, label: 'Orders' },
    { href: '/account/settings', icon: MdManageAccounts, label: 'Account information' },
  ];
  return (
    <section className="rh-page">
      <div className="rh-wrap rh-acc">
        <div>
          <p className="rh-acc-who">{me.name && <strong>{me.name}</strong>}<span className="rh-ltr">{me.email}</span></p>
          <nav className="rh-acc-menu" aria-label={t('My account')}>
            {items.map(({ href, icon: Icon, label }) => <a key={href} href={href} aria-current={href === active ? 'page' : undefined}><Icon aria-hidden="true" />{t(label)}</a>)}
          </nav>
        </div>
        <div>
          {termsDue(me) && (
            <section className="rh-card rh-news">
              <h2>{t('We have new terms of service')}</h2>
              <p>{t('Please read and accept the new terms before your next purchase. The eSIMs you already have keep working.')}</p>
              <TermsForm version={TERMS_VERSION} next={active} />
            </section>
          )}
          <h1>{title}</h1>
          {children}
        </div>
      </div>
    </section>
  );
}
