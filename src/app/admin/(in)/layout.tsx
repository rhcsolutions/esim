import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { currentAdmin, getCompany, homeOf } from '@/lib/auth';
import { SETTING_GROUPS } from '@/lib/settings-fields';
import AdminShell from './AdminShell';

// Everything under /admin except the sign-in page: only for a signed-in admin.
// The endpoints check the session themselves as well (src/lib/auth.ts).
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'eSIM admin | RHC Solutions' };

const ROLE = { super: 'Super admin', operator: 'Operator', manager: 'Company manager' };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await currentAdmin();
  if (!me) redirect('/admin/login');
  const unfinished = !(me.totpOn && me.hasPassword);
  const small = (await cookies()).get('adm_nav')?.value === 'small';
  return (
    <AdminShell email={me.email} role={me.role} roleName={me.role === 'manager' ? getCompany(me.companyId)?.name || ROLE.manager : ROLE[me.role]} home={homeOf(me)} settings={SETTING_GROUPS.map(({ id, title }) => ({ id, title }))} startCollapsed={small}>
      <main className="adm-main" id="main">
        {unfinished && (
          <p className="mb-4 rounded border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
            {me.hasPassword ? 'Two-step sign-in is off.' : 'This account has no password yet, so you cannot sign in again once this session ends.'}{' '}
            <a className="underline text-text-primary" href="/admin/account">Finish it on the Account page</a>.
          </p>
        )}
        {children}
      </main>
    </AdminShell>
  );
}
