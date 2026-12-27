'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { IconType } from 'react-icons';
import { FaBars, FaBell, FaCog, FaCreditCard, FaEnvelope, FaGift, FaInbox, FaBuilding, FaCode, FaGlobe, FaGoogle, FaImage, FaKey, FaListUl, FaMobileAlt, FaPlus, FaSearch, FaStore, FaUserFriends, FaUserLock, FaTelegramPlane, FaUsers, FaWallet, FaShieldAlt, FaSignOutAlt, FaSimCard, FaTimes, FaUserShield } from 'react-icons/fa';

type Item = { href: string; label: string; icon: IconType };

const SETTINGS_ICONS: Record<string, IconType> = { firsty: FaSimCard, esimaccess: FaSimCard, store: FaStore, search: FaSearch, zoho: FaUserFriends, privacy: FaUserLock, stripe: FaCreditCard, revolut: FaWallet, email: FaEnvelope, google: FaGoogle, gemini: FaImage, telegram: FaTelegramPlane, turnstile: FaShieldAlt, github: FaCode };

// Each part of a page is a link to its id on that page.
type Role = 'super' | 'operator' | 'manager';
const ESIMS: { title: string; items: Item[] } = {
  title: 'eSIMs',
  items: [
    { href: '/admin', label: 'Overview', icon: FaSimCard },
    { href: '/admin#firsty-alerts', label: 'Alerts', icon: FaBell },
    { href: '/admin#firsty-requests', label: 'Requests', icon: FaInbox },
    { href: '/admin#firsty-gifts', label: 'Gift codes', icon: FaGift },
    { href: '/admin#firsty-payments', label: 'Payments and prices', icon: FaCreditCard },
    { href: '/admin#firsty-order', label: 'Order an eSIM', icon: FaPlus },
    { href: '/admin#firsty-orders', label: 'Orders', icon: FaListUl },
  ],
};
const COMPANY: { title: string; items: Item[] } = {
  title: 'Company',
  items: [
    { href: '/admin/company', label: 'Order eSIMs', icon: FaPlus },
    { href: '/admin/company#orders', label: 'Orders', icon: FaListUl },
  ],
};
const menu = (role: Role, settings: { id: string; title: string }[]): { title: string; items: Item[] }[] => [
  role === 'manager' ? COMPANY : role === 'super' ? { ...ESIMS, items: [...ESIMS.items, { href: '/admin/pictures', label: 'Pictures', icon: FaImage }, { href: '/admin/translations', label: 'Translations', icon: FaGlobe }] } : ESIMS,
  ...(role === 'super'
    ? [{ title: 'Settings', items: [{ href: '/admin/settings', label: 'All settings', icon: FaCog }, ...settings.map((g) => ({ href: `/admin/settings#${g.id}`, label: g.title, icon: SETTINGS_ICONS[g.id] || FaCog }))] }]
    : []),
  {
    title: 'Account',
    items: [
      { href: '/admin/account', label: 'Personal information', icon: FaUserShield },
      { href: '/admin/account#password', label: 'Password', icon: FaKey },
      { href: '/admin/account#two-step', label: 'Two-step sign-in', icon: FaMobileAlt },
      { href: '/admin/account#preferences', label: 'Language and currency', icon: FaGlobe },
      ...(role === 'super' ? [{ href: '/admin/account#people', label: 'People', icon: FaUsers }, { href: '/admin/account#companies', label: 'Companies', icon: FaBuilding }] : []),
    ],
  },
];

export default function AdminShell({ email, role, roleName, home, settings, startCollapsed, children }: { email: string; role: Role; roleName: string; home: string; settings: { id: string; title: string }[]; startCollapsed: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(startCollapsed); // wide screens: icons only
  const [open, setOpen] = useState(false); // small screens: the menu slides in
  const [hash, setHash] = useState('');
  const navRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const read = () => setHash(window.location.hash);
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  // The pages fill in after they open, so the part a link names is not there
  // yet, and then moves. Follow it for a few seconds, or until the reader acts.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    const main = document.getElementById('main');
    if (!id || !main) return;
    const go = () => document.getElementById(id)?.scrollIntoView({ block: 'start' });
    const seen = new MutationObserver(go);
    const acts = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const stop = () => {
      seen.disconnect();
      clearTimeout(timer);
      acts.forEach((a) => window.removeEventListener(a, stop));
    };
    const timer = setTimeout(stop, 5000);
    acts.forEach((a) => window.addEventListener(a, stop, { passive: true }));
    seen.observe(main, { childList: true, subtree: true });
    go();
    return stop;
  }, [path]);

  useEffect(() => {
    if (!open) return;
    navRef.current?.querySelector('a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      openerRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    // A cookie, so the server already draws the menu the way it was left.
    document.cookie = `adm_nav=${next ? 'small' : 'full'}; Path=/admin; Max-Age=31536000; SameSite=Lax; Secure`;
  };

  const signOut = async () => {
    await fetch('/api/admin/session', { method: 'DELETE' }).catch(() => null);
    window.location.href = '/admin/login';
  };

  const groups = menu(role, settings);
  const here = path + hash;
  const current = groups.some((g) => g.items.some((i) => i.href === here)) ? here : path;

  return (
    <div className={`adm${collapsed ? ' adm-small' : ''}${open ? ' adm-open' : ''}`}>
      <header className="adm-bar">
        <button type="button" className="adm-toggle adm-wide" onClick={toggle} aria-expanded={!collapsed} aria-controls="adm-nav" aria-label={collapsed ? 'Expand the menu' : 'Collapse the menu'} title={collapsed ? 'Expand the menu' : 'Collapse the menu'}>
          <FaBars aria-hidden />
        </button>
        <button type="button" ref={openerRef} className="adm-toggle adm-narrow" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="adm-nav" aria-label={open ? 'Close the menu' : 'Open the menu'}>
          {open ? <FaTimes aria-hidden /> : <FaBars aria-hidden />}
        </button>
        <a className="adm-brand" href={home}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.png" alt="" width={26} height={26} />
          <span>eSIM Heimman</span>
        </a>
        <span className="adm-grow" />
        <a className="adm-who" href="/admin/account" title="Your account"><span className="rh-ltr">{email}</span><small>{roleName}</small></a>
        <button type="button" onClick={signOut}>
          <FaSignOutAlt aria-hidden /> Sign out
        </button>
      </header>
      <nav className="adm-nav" id="adm-nav" aria-label="Admin" ref={navRef}>
        {groups.map((g) => (
          <div key={g.title} className="adm-nav-group" role="group" aria-label={g.title}>
            <p aria-hidden>{g.title}</p>
            {g.items.map((i) => (
              <a key={i.href} href={i.href} aria-current={current === i.href ? 'page' : undefined} title={collapsed ? `${g.title}: ${i.label}` : i.label} onClick={() => setOpen(false)}>
                <i.icon aria-hidden /> <span>{i.label}</span>
              </a>
            ))}
          </div>
        ))}
      </nav>
      {open && <div className="adm-shade" onClick={() => setOpen(false)} />}
      <div className="adm-body">{children}</div>
    </div>
  );
}
