import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentAdmin } from '@/lib/auth';
import AdminBar from './AdminBar';

// Everything under /admin except the sign-in page: only for a signed-in admin.
// The endpoints check the session themselves as well (src/lib/auth.ts).
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'eSIM admin | RHC Solutions' };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await currentAdmin();
  if (!me) redirect('/admin/login');
  const unfinished = !(me.totpOn && me.hasPassword);
  return (
    <div className="adm">
      <AdminBar email={me.email} />
      <main className="adm-main" id="main">
        {unfinished && (
          <p className="mb-4 rounded border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
            {me.hasPassword ? 'Two-step sign-in is off.' : 'This account has no password yet, so you cannot sign in again once this session ends.'}{' '}
            <a className="underline text-text-primary" href="/admin/account">Finish it on the Account page</a>.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
