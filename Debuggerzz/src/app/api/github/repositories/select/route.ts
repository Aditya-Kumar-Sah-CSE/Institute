import { NextRequest, NextResponse } from 'next/server';
import {
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  enforceSameOriginCsrf,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import { executeSelectRepository } from '@/lib/github/service';

export const dynamic = 'force-dynamic';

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

  const rateLimited = enforceGitHubRateLimit('select_repo', user.id, 'sensitive');
  if (rateLimited) return rateLimited;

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
    const ctx = await buildGitHubServiceContext();
    const data = await executeSelectRepository(ctx, { user, body });
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return jsonGitHubError(err);
  }
}

