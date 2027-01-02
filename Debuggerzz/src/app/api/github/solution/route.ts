import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import { createSupabaseGitHubSyncStore } from '@/lib/github/sync-store';
import { executeGetSolution } from '@/lib/github/sync-service';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      { status: 401 }
    );
  }

  const rateLimited = enforceGitHubRateLimit('solution_get', user.id, 'standard');
  if (rateLimited) return rateLimited;

  const params = request.nextUrl.searchParams;
  const problemId = params.get('problemId');
  const problemSlug = params.get('problemSlug');
  const language = params.get('language');
  const ref = params.get('ref');
  const ifNoneMatch = request.headers.get('if-none-match');

  try {
    const baseCtx = await buildGitHubServiceContext();
    const adminClient = await createAdminClient();
    const syncStore = createSupabaseGitHubSyncStore(adminClient);

    const res = await executeGetSolution(
      {
        client: baseCtx.client,
        connectionStore: baseCtx.store,
        syncStore,
      },
      { user, problemId, problemSlug, language, ref, ifNoneMatch }
    );

    const headers: Record<string, string> = {
      'Cache-Control': 'private, no-cache',
    };
    if (res.etag) {
      headers.ETag = res.etag;
    }

    if (res.status === 304) {
      return new NextResponse(null, { status: 304, headers });
    }

    return NextResponse.json(res.body, { status: 200, headers });
  } catch (err) {
    return jsonGitHubError(err);
  }
}

