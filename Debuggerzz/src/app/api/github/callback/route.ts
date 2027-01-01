import { NextRequest, NextResponse } from 'next/server';
import {
  applyCookies,
  buildGitHubServiceContext,
  enforceGitHubRateLimit,
  getAuthenticatedSupabaseUser,
  resolveSafeCallbackRedirectUri,
} from '@/lib/github/next-runtime';
import {
  GITHUB_INSTALL_RETURN_COOKIE,
  GITHUB_INSTALL_STATE_COOKIE,
  executeGitHubCallback,
  sanitizeGitHubReturnPath,
} from '@/lib/github/service';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedSupabaseUser();
  if (!user) {
    return NextResponse.redirect(new URL('/login?next=%2Fsettings%2Fprofile', request.url));
  }

  const rateLimited = enforceGitHubRateLimit('callback', user.id, 'auth');
  if (rateLimited) return rateLimited;

  const cookieState = request.cookies.get(GITHUB_INSTALL_STATE_COOKIE)?.value ?? null;
  const cookieReturnTo = request.cookies.get(GITHUB_INSTALL_RETURN_COOKIE)?.value ?? null;
  const fallbackReturn = sanitizeGitHubReturnPath(cookieReturnTo);

  try {
    const ctx = await buildGitHubServiceContext({ requireOAuth: true });
    const result = await executeGitHubCallback(ctx, {
      user,
      searchParams: request.nextUrl.searchParams,
      cookieState,
      cookieReturnTo,
      callbackRedirectUri: resolveSafeCallbackRedirectUri(request),
    });

    const response = NextResponse.redirect(new URL(result.redirectPath, request.url));
    response.headers.set('Cache-Control', 'no-store');
    applyCookies(response, result.cookies);
    return response;
  } catch {
    const sep = fallbackReturn.includes('?') ? '&' : '?';
    const response = NextResponse.redirect(new URL(`${fallbackReturn}${sep}github_error=unavailable`, request.url));
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set(GITHUB_INSTALL_STATE_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 0, path: '/api/github/callback' });
    response.cookies.set(GITHUB_INSTALL_RETURN_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 0, path: '/api/github/callback' });
    return response;
  }
}

