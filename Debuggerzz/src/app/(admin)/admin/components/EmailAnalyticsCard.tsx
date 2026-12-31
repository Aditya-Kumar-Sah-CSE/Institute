import Card from '@/components/ui/Card';
import { getUser } from '@/lib/supabase/server';
import { getOrCreateProfile } from '@/lib/profile';
import { isAdminRole } from '@/lib/role-utils';
import { isSuperAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { getUnifiedEmailAnalytics } from '@/lib/email/analyticsDashboard';
import EmailAnalyticsDashboard from './EmailAnalyticsDashboard';

export default async function EmailAnalyticsCard() {
  // Defense-in-depth: strictly hidden from faculty/instructors and students
  const user = await getUser();
  if (!user) return null;
  const profile = await getOrCreateProfile(user);
  const allowed =
    isSuperAdmin({ email: user.email, role: profile?.role }) ||
    isAdminRole(profile?.role);
  if (!allowed) return null;

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) return null;

  const initial = await getUnifiedEmailAnalytics(adminClient, { preset: '7d' });

  return (
    <Card variant="glass" padding="lg">
      <EmailAnalyticsDashboard initial={initial} />
    </Card>
  );
}
