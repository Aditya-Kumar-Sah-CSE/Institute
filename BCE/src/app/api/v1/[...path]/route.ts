import { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { executeBffProxyRequest } from '@/lib/fastapi-proxy';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

async function resolveCookieSessionToken(): Promise<string | null> {
  try {
    // Only forwards caller's Supabase JWT to FastAPI; all auth & RBAC verification happens in FastAPI.
    const supabase = await createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token || null;
  } catch {
    return null;
  }
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path = [] } = await context.params;
  return executeBffProxyRequest(request, path, {
    resolveCookieAccessToken: resolveCookieSessionToken,
  });
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
