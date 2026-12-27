import { FaReceipt, FaSimCard, FaUserCog } from 'react-icons/fa';
import type { Customer } from '@/lib/customers';

/** The frame of the signed-in customer's pages: who is signed in, the menu, and the page. */
export default function AccountFrame({ me, active, title, t, children }: { me: Customer; active: string; title: string; t: (s: string) => string; children: React.ReactNode }) {
  const items = [
    { href: '/account', icon: FaSimCard, label: 'My eSIMs' },
    { href: '/account/orders', icon: FaReceipt, label: 'Orders' },
    { href: '/account/settings', icon: FaUserCog, label: 'Account information' },
  ];
  return (
    <section className="rh-phero rh-gridbg">
      <div className="rh-wrap rh-acc">
        <div>
          <p className="rh-acc-who">{me.name && <strong>{me.name}</strong>}<span className="rh-ltr">{me.email}</span></p>
          <nav className="rh-acc-menu" aria-label={t('My account')}>
            {items.map(({ href, icon: Icon, label }) => <a key={href} href={href} aria-current={href === active ? 'page' : undefined}><Icon aria-hidden="true" />{t(label)}</a>)}
          </nav>
        </div>
        <div>
          <h1>{title}</h1>
          {children}
        </div>
      </div>
    </section>
  );
}
