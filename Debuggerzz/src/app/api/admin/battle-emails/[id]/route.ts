import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { isSafeExternalUrl } from '@/lib/email/config';

export const dynamic = 'force-dynamic';

function isSafeCtaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  return isSafeExternalUrl(trimmed);
}

const patchSchema = z.object({
  battle_id: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(200).optional(),
  heading: z.string().trim().min(1).max(200).optional(),
  body_text: z.string().trim().min(1).max(8000).optional(),
  cta_label: z.string().trim().min(1).max(60).optional(),
  cta_url: z.string().trim().min(1).max(500).refine(isSafeCtaUrl, {
    message: 'CTA URL must be a relative path (/...) or an https:// URL.',
  }).optional(),
  audience: z.enum(['participants', 'all_students']).optional(),
});

function authErrorResponse(err: unknown) {
  const e = err as { status?: number; message?: string };
  const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 403;
  return NextResponse.json(
    { success: false, error: e?.message || 'Admin or Developer access required.' },
    { status }
  );
}

function isValidUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let adminActor;
  try {
    adminActor = await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ success: false, error: 'Invalid campaign ID' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid update payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { data, error } = await adminClient
    .from('coding_battle_email_campaigns')
    .update({
      ...parsed.data,
      updated_by: adminActor.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id, battle_id, subject, heading, body_text, cta_label, cta_url, audience, status, sent_count, failed_count, skipped_count, last_sent_at, updated_at')
    .maybeSingle();

  if (error) {
    if (error.code === '42P01') {
      return NextResponse.json(
        { success: false, code: 'MIGRATION_167_PENDING', error: 'Migration 167 is required to edit saved drafts.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ success: false, error: 'Campaign not found' }, { status: 404 });
  }

  return NextResponse.json({ success: true, data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ success: false, error: 'Invalid campaign ID' }, { status: 400 });
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { error } = await adminClient
    .from('coding_battle_email_campaigns')
    .delete()
    .eq('id', id);

  if (error) {
    if (error.code === '42P01') {
      return NextResponse.json(
        { success: false, code: 'MIGRATION_167_PENDING', error: 'Migration 167 is required to delete saved drafts.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

