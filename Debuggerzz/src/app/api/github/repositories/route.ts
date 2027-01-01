import { NextRequest, NextResponse } from 'next/server';
import {
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import { executeListRepositories } from '@/lib/github/service';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
      { status: 401 }
    );
  }

  const rateLimited = enforceGitHubRateLimit('repositories', user.id, 'standard');
  if (rateLimited) return rateLimited;

  const page = Number.parseInt(request.nextUrl.searchParams.get('page') || '1', 10);
  const perPage = Number.parseInt(request.nextUrl.searchParams.get('per_page') || '50', 10);

  try {
    const ctx = await buildGitHubServiceContext();
    const data = await executeListRepositories(ctx, {
      user,
      page: Number.isFinite(page) ? page : 1,
      perPage: Number.isFinite(perPage) ? perPage : 50,
    });
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return jsonGitHubError(err);
  }
}

