import { redirect } from 'next/navigation';
import { currentAdmin, homeOf } from '@/lib/auth';
import Esims from './Esims';

// Orders, requests, gift codes and payments: for super admins and operators. A company's manager has a page of their own.
export default async function EsimsPage() {
  const me = await currentAdmin();
  if (!me) redirect('/admin/login');
  if (me.role === 'manager') redirect(homeOf(me));
  return <Esims isSuper={me.role === 'super'} />;
}
