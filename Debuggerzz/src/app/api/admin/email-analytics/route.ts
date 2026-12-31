import { NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { getOrCreateProfile } from '@/lib/profile';
import { ADMIN_ROLES } from '@/lib/auth';
import { normalizeRole } from '@/lib/role-utils';
import { isSuperAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import {
  getEmailTemplatePreviews,
  getRecipientAnalyticsPage,
  getUnifiedEmailAnalytics,
} from '@/lib/email/analyticsDashboard';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const view = (searchParams.get('view') || 'overview').trim().toLowerCase();
  const forceRefresh = searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

  if (view === 'previews') {
    const data = await getEmailTemplatePreviews(
      adminClient,
      { id: user.id, email: user.email, name: profile?.name || 'Admin' },
      { forceRefresh }
    );
    return NextResponse.json({ success: true, view: 'previews', data });
  }

  if (view === 'recipients') {
    const page = Number.parseInt(searchParams.get('page') || '1', 10) || 1;
    const pageSize = Number.parseInt(searchParams.get('pageSize') || '15', 10) || 15;
    const data = await getRecipientAnalyticsPage(adminClient, {
      search: searchParams.get('search') || '',
      status: searchParams.get('status') || 'all',
      campaign: searchParams.get('campaign') || 'all',
      startDate: searchParams.get('start') || '',
      endDate: searchParams.get('end') || '',
      page,
      pageSize,
    });
    return NextResponse.json({ success: true, view: 'recipients', data });
  }

  const analytics = await getUnifiedEmailAnalytics(adminClient, {
    preset: searchParams.get('range') || '7d',
    start: searchParams.get('start'),
    end: searchParams.get('end'),
    forceRefresh,
  });

  return NextResponse.json({ success: true, view: 'overview', data: analytics });
}
