import { NextRequest, NextResponse } from 'next/server';
import {
  enforceGitHubRateLimit,
  enforceSameOriginCsrf,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import { executeDisconnectConnection, executeGetConnection } from '@/lib/github/service';
import { createAdminClient } from '@/lib/supabase/server';
import { createSupabaseGitHubStore } from '@/lib/github/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      { status: 401 }
    );
  }

  const rateLimited = enforceGitHubRateLimit('connection_get', user.id, 'standard');
  if (rateLimited) return rateLimited;

  try {
    const adminClient = await createAdminClient();
    const store = createSupabaseGitHubStore(adminClient);
    const data = await executeGetConnection({ store }, { user });
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return jsonGitHubError(err);
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      { status: 401 }
    );
  }

  const csrfRejected = enforceSameOriginCsrf(request);
  if (csrfRejected) return csrfRejected;

  const rateLimited = enforceGitHubRateLimit('connection_delete', user.id, 'sensitive');
  if (rateLimited) return rateLimited;

  try {
    const adminClient = await createAdminClient();
    const store = createSupabaseGitHubStore(adminClient);
    const data = await executeDisconnectConnection({ store }, { user });
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return jsonGitHubError(err);
  }
}
