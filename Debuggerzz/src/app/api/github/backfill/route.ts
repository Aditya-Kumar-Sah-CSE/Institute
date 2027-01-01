import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  enforceSameOriginCsrf,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import {
  createSupabaseGitHubBackfillStore,
  createSupabaseGitHubSyncStore,
} from '@/lib/github/sync-store';
import { executeBackfillSolvedSolutions } from '@/lib/github/sync-service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      { status: 401 }
    );
  }

  const rateLimited = enforceGitHubRateLimit('backfill_get', user.id, 'standard');
  if (rateLimited) return rateLimited;

  try {
    const baseCtx = await buildGitHubServiceContext();
    const adminClient = await createAdminClient();
    const res = await executeBackfillSolvedSolutions(
      {
        client: baseCtx.client,
        connectionStore: baseCtx.store,
        syncStore: createSupabaseGitHubSyncStore(adminClient),
        backfillStore: createSupabaseGitHubBackfillStore(adminClient),
      },
      { user, dryRun: true }
    );
    return NextResponse.json(res.body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return jsonGitHubError(err);
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      { status: 401 }
    );
  }

  const csrfRejected = enforceSameOriginCsrf(request);
  if (csrfRejected) return csrfRejected;

  const rateLimited = enforceGitHubRateLimit('backfill_post', user.id, 'sensitive');
  if (rateLimited) return rateLimited;

  try {
    const baseCtx = await buildGitHubServiceContext();
    const adminClient = await createAdminClient();
    const res = await executeBackfillSolvedSolutions(
      {
        client: baseCtx.client,
        connectionStore: baseCtx.store,
        syncStore: createSupabaseGitHubSyncStore(adminClient),
        backfillStore: createSupabaseGitHubBackfillStore(adminClient),
      },
      { user, dryRun: false, batchSize: 25 }
    );
    return NextResponse.json(res.body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return jsonGitHubError(err);
  }
}
