import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { checkRateLimitByTier, type RateLimitTier } from '@/lib/rate-limit';
import { checkCookieCsrfOrigin } from '@/lib/fastapi-proxy';
import { loadGitHubAppConfig, type LoadGitHubAppConfigOptions } from './config';
import { GitHubApiClient } from './client';
import { InstallationTokenManager } from './tokens';
import { createSupabaseGitHubStore } from './store';
import {
  toGitHubErrorResponseBody,
  type CookieInstruction,
  type ServiceContext,
} from './service';

const sharedTokenManagers = new Map<string, InstallationTokenManager>();

function getSharedTokenManager(config: ReturnType<typeof loadGitHubAppConfig>): InstallationTokenManager {
  const key = `${config.appId}:${config.apiBaseUrl}`;
  let mgr = sharedTokenManagers.get(key);
  if (!mgr) {
    mgr = new InstallationTokenManager({ config });
    sharedTokenManagers.set(key, mgr);
  }
  return mgr;
}

export async function getAuthenticatedSupabaseUser(): Promise<{ id: string } | null> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user?.id) return null;
  return { id: user.id };
}

export async function buildGitHubServiceContext(
  options: LoadGitHubAppConfigOptions = {}
): Promise<ServiceContext> {
  const config = loadGitHubAppConfig(options);
  const adminClient = await createAdminClient();
  const client = new GitHubApiClient({ config, tokenManager: getSharedTokenManager(config) });
  const store = createSupabaseGitHubStore(adminClient);
  return { config, client, store };
}

export function enforceGitHubRateLimit(
  scope: string,
  identifier: string,
  tier: RateLimitTier = 'sensitive'
): NextResponse | null {
  const rl = checkRateLimitByTier(`github:${scope}:${identifier}`, tier);
  if (rl.success) return null;
  return NextResponse.json(
    {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: rl.error || 'Too many requests. Please wait a moment.',
      },
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(rl.retryAfterSeconds ?? 60),
      },
    }
  );
}

/**
 * Reuses fastapi-proxy's strict same-origin CSRF check for cookie-authenticated mutations.
 */
export function enforceSameOriginCsrf(request: NextRequest): NextResponse | null {
  const result = checkCookieCsrfOrigin({
    method: request.method,
    hasBearerAuth: false,
    originHeader: request.headers.get('origin'),
    refererHeader: request.headers.get('referer'),
    requestOrigin: new URL(request.url).origin,
    env: process.env,
  });
  if (result.ok) return null;
  return NextResponse.json(
    { success: false, error: { code: result.code, message: result.message } },
    { status: 403 }
  );
}

export function applyCookies(response: NextResponse, cookies: CookieInstruction[]): void {
  for (const c of cookies) {
    response.cookies.set(c.name, c.value, {
      httpOnly: c.httpOnly,
      secure: c.secure,
      sameSite: c.sameSite,
      maxAge: c.maxAge,
      path: c.path,
    });
  }
}

export function jsonGitHubError(err: unknown): NextResponse {
  const mapped = toGitHubErrorResponseBody(err);
  const headers: Record<string, string> = {};
  if (mapped.retryAfter) {
    headers['Retry-After'] = String(mapped.retryAfter);
  }
  return NextResponse.json(mapped.body, { status: mapped.status, headers });
}

export function resolveSafeCallbackRedirectUri(request: NextRequest): string {
  const configured = (process.env.GITHUB_CALLBACK_URL || '').trim();
  if (configured) {
    return configured;
  }
  return new URL('/api/github/callback', request.url).toString();
}
