import { redirect } from 'next/navigation';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';
import { AdminPanelClient } from '@/src/components/AdminPanelClient';

export const dynamic = 'force-dynamic';

export default async function AdminPanelPage() {
  const adminSession = await verifyAdminSessionFromCookies();
  if (!adminSession) {
    redirect('/auth?next=/admin&mode=admin');
  }

  return <AdminPanelClient adminEmail={adminSession.email} />;
}
