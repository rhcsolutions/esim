import { redirect } from 'next/navigation';
import { currentAdmin, homeOf } from '@/lib/auth';
import CompanyShop from './CompanyShop';

export default async function CompanyPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const me = await currentAdmin();
  if (me?.role !== 'manager') redirect(me ? homeOf(me) : '/admin/login');
  return <CompanyShop paid={(await searchParams).paid === '1'} />;
}
