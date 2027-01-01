import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  enforceSameOriginCsrf,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import { createSupabaseGitHubSyncStore } from '@/lib/github/sync-store';
import { MAX_SYNC_BATCH_TOTAL_BYTES, executeSyncBatch } from '@/lib/github/sync-service';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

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

  const rateLimited = enforceGitHubRateLimit('sync_batch', user.id, 'heavy');
  if (rateLimited) return rateLimited;

  const declaredLen = Number.parseInt(request.headers.get('content-length') || '0', 10);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_SYNC_BATCH_TOTAL_BYTES + 128_000) {
    return NextResponse.json(
      { success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Batch request exceeds maximum allowed size.' } },
      { status: 413 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } },
      { status: 400 }
    );
  }

  try {
    const baseCtx = await buildGitHubServiceContext();
    const adminClient = await createAdminClient();
    const syncStore = createSupabaseGitHubSyncStore(adminClient);

    const res = await executeSyncBatch(
      {
        client: baseCtx.client,
        connectionStore: baseCtx.store,
        syncStore,
      },
      { user, body }
    );

    return NextResponse.json(res.body, {
      status: res.status,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return jsonGitHubError(err);
  }
}

