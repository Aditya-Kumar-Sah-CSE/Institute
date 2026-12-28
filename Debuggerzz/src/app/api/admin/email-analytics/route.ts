import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { getOrCreateProfile } from '@/lib/profile';
import { ADMIN_ROLES } from '@/lib/auth';
import { normalizeRole } from '@/lib/role-utils';
import { isSuperAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { getComprehensiveEmailAnalytics } from '@/lib/email/service';
import { getBrevoAnalyticsDashboardData } from '@/lib/email/brevoClient';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const profile = await getOrCreateProfile(user);
  const role = normalizeRole(profile?.role);
  const allowed =
    isSuperAdmin({ email: user.email, role: profile?.role }) ||
    ADMIN_ROLES.map(normalizeRole).includes(role);

  if (!allowed) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const [analytics, brevo] = await Promise.all([
    getComprehensiveEmailAnalytics(adminClient),
    getBrevoAnalyticsDashboardData(adminClient),
  ]);
  return NextResponse.json({ success: true, data: { ...analytics, brevo } });
}
