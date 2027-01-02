import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import { createSupabaseGitHubSyncStore } from '@/lib/github/sync-store';
import { executeGetSolutionHistory } from '@/lib/github/sync-service';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      { status: 401 }
    );
  }

  const rateLimited = enforceGitHubRateLimit('solution_history', user.id, 'standard');
  if (rateLimited) return rateLimited;

  const params = request.nextUrl.searchParams;
  const problemId = params.get('problemId');
  const problemSlug = params.get('problemSlug');
  const language = params.get('language');
  const rawLimit = params.get('perPage');
  const perPage = rawLimit ? Number.parseInt(rawLimit, 10) : undefined;

  try {
    const baseCtx = await buildGitHubServiceContext();
    const adminClient = await createAdminClient();
    const syncStore = createSupabaseGitHubSyncStore(adminClient);

    const res = await executeGetSolutionHistory(
      {
        client: baseCtx.client,
        connectionStore: baseCtx.store,
        syncStore,
      },
      { user, problemId, problemSlug, language, perPage }
    );

    return NextResponse.json(res.body, {
      status: res.status,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    return jsonGitHubError(err);
  }
}

