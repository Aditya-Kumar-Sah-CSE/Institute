import { NextRequest, NextResponse } from 'next/server';
import {
  applyCookies,
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  getAuthenticatedSupabaseUser,
  jsonGitHubError,
} from '@/lib/github/next-runtime';
import { executeGitHubInstall } from '@/lib/github/service';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.redirect(new URL('/login?next=%2Fsettings%2Fprofile', request.url));
  }

  const rateLimited = enforceGitHubRateLimit('install', user.id, 'auth');
  if (rateLimited) return rateLimited;

  try {
    const ctx = await buildGitHubServiceContext({ requireAppSlug: true });
    const returnTo = request.nextUrl.searchParams.get('return_to');
    const result = await executeGitHubInstall(ctx, { user, returnTo });

    const response = NextResponse.redirect(result.redirectUrl);
    response.headers.set('Cache-Control', 'no-store');
    applyCookies(response, result.cookies);
    return response;
  } catch (err) {
    return jsonGitHubError(err);
  }
}

