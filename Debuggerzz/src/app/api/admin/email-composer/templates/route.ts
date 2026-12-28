import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { sanitizeEmailHtml, sanitizeEmailHref, sanitizeHeaderText } from '@/lib/email/sanitize';

export const dynamic = 'force-dynamic';

const templateSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(60).default('manual_campaign'),
  subject: z.string().trim().min(1).max(200),
  heading: z.string().trim().min(1).max(200),
  body_html: z.string().trim().min(1).max(16000),
  cta_label: z.string().trim().min(1).max(60).default('Open Debuggerzz'),
  cta_url: z.string().trim().min(1).max(500).refine((v) => Boolean(sanitizeEmailHref(v)), {
    message: 'CTA URL must be a safe relative /path or https:// URL.',
  }),
});

function authErrorResponse(err: unknown) {
  const e = err as { status?: number; message?: string };
  const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 403;
  return NextResponse.json(
    { success: false, error: e?.message || 'Admin or Developer access required.' },
    { status }
  );
}

export async function GET() {
  try {
    await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { data, error } = await adminClient
    .from('email_templates')
    .select('id, name, category, subject, heading, body_html, cta_label, cta_url, updated_at')
    .order('updated_at', { ascending: false })
    .limit(60);

  if (error?.code === '42P01') {
    return NextResponse.json({ success: true, storageReady: false, templates: [] });
  }
  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, storageReady: true, templates: data || [] });
}

export async function POST(request: Request) {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = templateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid template fields', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const safeRow = {
    name: sanitizeHeaderText(parsed.data.name, 120),
    category: sanitizeHeaderText(parsed.data.category, 60),
    subject: sanitizeHeaderText(parsed.data.subject, 200),
    heading: sanitizeHeaderText(parsed.data.heading, 200),
    body_html: sanitizeEmailHtml(parsed.data.body_html),
    cta_label: sanitizeHeaderText(parsed.data.cta_label, 60),
    cta_url: sanitizeEmailHref(parsed.data.cta_url) || '/dashboard',
    updated_by: actor.id,
    updated_at: new Date().toISOString(),
  };

  const res = parsed.data.id
    ? await adminClient
        .from('email_templates')
        .update(safeRow)
        .eq('id', parsed.data.id)
        .select('id, name, category, subject, heading, body_html, cta_label, cta_url, updated_at')
        .single()
    : await adminClient
        .from('email_templates')
        .insert({ ...safeRow, created_by: actor.id })
        .select('id, name, category, subject, heading, body_html, cta_label, cta_url, updated_at')
        .single();

  if (res.error) {
    if (res.error.code === '42P01') {
      return NextResponse.json(
        { success: false, code: 'MIGRATION_168_PENDING', error: 'Reusable templates require migration 168.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: res.error.message }, { status: 500 });
  }

  try {
    await adminClient.from('email_audit_logs').insert({
      actor_id: actor.id,
      actor_email: actor.email,
      action: parsed.data.id ? 'template_updated' : 'template_created',
      target_summary: { templateId: res.data.id, name: safeRow.name, category: safeRow.category },
    });
  } catch {
    // Non-blocking if migration 168 audit table pending
  }

  return NextResponse.json({ success: true, data: res.data }, { status: parsed.data.id ? 200 : 201 });
}

export async function DELETE(request: Request) {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ success: false, error: 'Invalid template ID' }, { status: 400 });
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { error } = await adminClient.from('email_templates').delete().eq('id', id);
  if (error) {
    if (error.code === '42P01') {
      return NextResponse.json({ success: false, error: 'Migration 168 pending.' }, { status: 503 });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  try {
    await adminClient.from('email_audit_logs').insert({
      actor_id: actor.id,
      actor_email: actor.email,
      action: 'template_deleted',
      target_summary: { templateId: id },
    });
  } catch {
    // Ignore pre-migration
  }

  return NextResponse.json({ success: true });
}

