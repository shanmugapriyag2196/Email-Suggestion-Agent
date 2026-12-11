import { auth } from '@/auth';
import { Dashboard } from '@/components/Dashboard';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const session = await auth();
  return <Dashboard userEmail={session?.user?.email ?? ''} />;
}
