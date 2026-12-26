'use client';

import { usePathname } from 'next/navigation';
import { FaCog, FaSignOutAlt, FaSimCard, FaUserShield } from 'react-icons/fa';

const LINKS = [
  { href: '/admin', label: 'eSIMs', icon: FaSimCard },
  { href: '/admin/settings', label: 'Settings', icon: FaCog },
  { href: '/admin/account', label: 'Account', icon: FaUserShield },
];

export default function AdminBar({ email }: { email: string }) {
  const path = usePathname();
  const signOut = async () => {
    await fetch('/api/admin/session', { method: 'DELETE' }).catch(() => null);
    window.location.href = '/admin/login';
  };
  return (
    <header className="adm-bar">
      <nav className="adm-bar-in" aria-label="Admin">
        <a className="adm-brand" href="/admin">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" width={26} height={26} />
          <span>eSIM admin</span>
        </a>
        {LINKS.map((l) => (
          <a key={l.href} href={l.href} aria-current={path === l.href ? 'page' : undefined}>
            <l.icon aria-hidden /> {l.label}
          </a>
        ))}
        <span className="adm-grow" />
        <span className="hidden text-sm text-text-muted sm:inline rh-ltr">{email}</span>
        <button type="button" onClick={signOut}>
          <FaSignOutAlt aria-hidden /> Sign out
        </button>
      </nav>
    </header>
  );
}
