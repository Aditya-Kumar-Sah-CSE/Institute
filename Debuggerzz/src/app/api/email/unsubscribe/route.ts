import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { verifyUnsubscribeToken } from '@/lib/email/tokens';
import { normalizeEmail, type UnsubscribeScope } from '@/lib/email/config';

async function applyUnsubscribe(
  adminClient: any,
  userId: string,
  scope: UnsubscribeScope,
  resubscribe = false
) {
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    user_id: userId,
    updated_at: nowIso,
  };

  if (scope === 'all') {
    patch.unsubscribed_all = !resubscribe;
    patch.unsubscribed_at = resubscribe ? null : nowIso;
    if (!resubscribe) {
      patch.enrollment_confirmation_enabled = false;
      patch.daily_progress_enabled = false;
      patch.weekly_summary_enabled = false;
    } else {
      patch.enrollment_confirmation_enabled = true;
      patch.daily_progress_enabled = true;
      patch.weekly_summary_enabled = true;
    }
  } else if (scope === 'sheet_enrollment' || scope === 'course_enrollment') {
    patch.enrollment_confirmation_enabled = resubscribe;
    if (resubscribe) patch.unsubscribed_all = false;
  } else if (scope === 'coding_battle') {
    patch.unsubscribed_all = !resubscribe;
    patch.unsubscribed_at = resubscribe ? null : nowIso;
  } else if (scope === 'daily_progress') {
    patch.daily_progress_enabled = resubscribe;
    if (resubscribe) patch.unsubscribed_all = false;
  } else if (scope === 'weekly_summary') {
    patch.weekly_summary_enabled = resubscribe;
    if (resubscribe) patch.unsubscribed_all = false;
  }

  const { error } = await adminClient
    .from('student_email_preferences')
    .upsert(patch, { onConflict: 'user_id' });

  if (error) {
    throw new Error(error.message);
  }

  const { data: profile } = await adminClient
    .from('profiles')
    .select('email')
    .eq('id', userId)
    .maybeSingle();

  const normalized = normalizeEmail(profile?.email);
  if (normalized && scope === 'all') {
    if (!resubscribe) {
      await adminClient.from('email_suppressions').upsert(
        {
          email: normalized,
          reason: 'unsubscribed',
          provider: 'one_click_link',
          suppressed_at: nowIso,
        },
        { onConflict: 'email' }
      );
    } else {
      await adminClient
        .from('email_suppressions')
        .delete()
        .eq('email', normalized)
        .eq('reason', 'unsubscribed');
    }
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');
  const payload = verifyUnsubscribeToken(token);

  if (!payload) {
    return NextResponse.json(
      { success: false, error: 'Invalid or expired unsubscribe token.' },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    scope: payload.scope,
  });
}

/**
 * Supports RFC 8058 One-Click Unsubscribe (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`)
 * as well as explicit JSON confirmation from /unsubscribe.
 */
export async function POST(request: Request) {
  const { searchParams } = new URL(request.url);
  let token = searchParams.get('token') || '';
  let scopeOverride: UnsubscribeScope | null = null;
  let resubscribe = false;

  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      const body = await request.json();
      if (typeof body?.token === 'string' && !token) token = body.token;
      if (
        body?.scope === 'all' ||
        body?.scope === 'sheet_enrollment' ||
        body?.scope === 'course_enrollment' ||
        body?.scope === 'daily_progress' ||
        body?.scope === 'weekly_summary' ||
        body?.scope === 'coding_battle'
      ) {
        scopeOverride = body.scope;
      }
      if (body?.resubscribe === true) resubscribe = true;
    } catch {
      // Fall through to query token validation
    }
  }

  const payload = verifyUnsubscribeToken(token);
  if (!payload) {
    return NextResponse.json(
      { success: false, error: 'Invalid or expired unsubscribe link.' },
      { status: 400 }
    );
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      { success: false, error: 'Service unavailable.' },
      { status: 500 }
    );
  }

  // Prevent a scoped token from modifying unrelated categories on either unsubscribe or resubscribe
  const effectiveScope =
    scopeOverride !== null && (payload.scope === 'all' || scopeOverride === payload.scope)
      ? scopeOverride
      : payload.scope;
  try {
    await applyUnsubscribe(adminClient, payload.userId, effectiveScope, resubscribe);
    return NextResponse.json({
      success: true,
      scope: effectiveScope,
      resubscribed: resubscribe,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to update preference' },
      { status: 500 }
    );
  }
}

