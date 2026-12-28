import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient, getUser } from '@/lib/supabase/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { defaultEmailPreferences } from '@/lib/email/service';
import { normalizeEmail } from '@/lib/email/config';

const updateSchema = z.object({
  enrollment_confirmation_enabled: z.boolean().optional(),
  daily_progress_enabled: z.boolean().optional(),
  weekly_summary_enabled: z.boolean().optional(),
  unsubscribed_all: z.boolean().optional(),
  preferred_send_hour_ist: z.number().int().min(0).max(23).optional(),
  timezone: z.string().min(1).max(64).optional(),
});

export async function GET() {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('student_email_preferences')
    .select(
      'user_id, enrollment_confirmation_enabled, daily_progress_enabled, weekly_summary_enabled, unsubscribed_all, unsubscribed_at, preferred_send_hour_ist, timezone'
    )
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) {
    if (error.code === '42P01') {
      return NextResponse.json({
        success: true,
        data: defaultEmailPreferences(user.id),
        migrationPending: true,
      });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    data: data || defaultEmailPreferences(user.id),
  });
}

export async function PATCH(request: Request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  let parsed;
  try {
    parsed = updateSchema.safeParse(await request.json());
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
  }

  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Invalid preferences payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const patch = parsed.data;
  const supabase = await createClient();
  const nowIso = new Date().toISOString();

  const updateRow: Record<string, unknown> = {
    user_id: user.id,
    ...patch,
    updated_at: nowIso,
  };

  if (patch.unsubscribed_all === true) {
    updateRow.unsubscribed_at = nowIso;
  } else if (patch.unsubscribed_all === false) {
    updateRow.unsubscribed_at = null;
  }

  const { data, error } = await supabase
    .from('student_email_preferences')
    .upsert(updateRow, { onConflict: 'user_id' })
    .select(
      'user_id, enrollment_confirmation_enabled, daily_progress_enabled, weekly_summary_enabled, unsubscribed_all, unsubscribed_at, preferred_send_hour_ist, timezone'
    )
    .single();

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }

  // Keep global suppression list synced when toggling global unsubscribe
  const adminClient = await getOptionalAdminClient();
  const normalized = normalizeEmail(user.email);
  if (adminClient && normalized && typeof patch.unsubscribed_all === 'boolean') {
    if (patch.unsubscribed_all) {
      await adminClient.from('email_suppressions').upsert(
        {
          email: normalized,
          reason: 'unsubscribed',
          provider: 'user_settings',
          suppressed_at: nowIso,
        },
        { onConflict: 'email' }
      );
    } else {
      // Remove only self-service unsubscribe entries; never clear hard bounces/complaints!
      await adminClient
        .from('email_suppressions')
        .delete()
        .eq('email', normalized)
        .eq('reason', 'unsubscribed');
    }
  }

  return NextResponse.json({ success: true, data });
}

