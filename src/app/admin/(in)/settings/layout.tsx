import { redirect } from 'next/navigation';
import { currentAdmin, homeOf } from '@/lib/auth';

// Settings are a super admin's.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const me = await currentAdmin();
  if (me?.role !== 'super') redirect(me ? homeOf(me) : '/admin/login');
  return children;
}
