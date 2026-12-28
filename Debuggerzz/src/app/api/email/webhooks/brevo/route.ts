import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { normalizeEmail } from '@/lib/email/config';

const EVENT_TO_REASON: Record<
  string,
  'hard_bounce' | 'soft_bounce_limit' | 'complaint' | 'blocked' | 'invalid_email' | 'unsubscribed'
> = {
  hard_bounce: 'hard_bounce',
  hardbounce: 'hard_bounce',
  invalid_email: 'invalid_email',
  blocked: 'blocked',
  spam: 'complaint',
  complaint: 'complaint',
  unsubscribed: 'unsubscribed',
  unsubscribe: 'unsubscribed',
};

function verifyWebhookSecret(request: Request): boolean {
  const configured = (process.env.EMAIL_WEBHOOK_SECRET || '').trim();
  if (!configured) return false;
  const provided =
    request.headers.get('x-webhook-secret') ||
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
    '';
  if (!provided) return false;

  const actual = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expected = crypto.createHash('sha256').update(configured, 'utf8').digest();
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Webhook endpoint for Brevo (or compatible providers) transactional delivery events.
 * Suppresses hard bounces, blocks, invalid emails, complaints, and unsubscribes immediately.
 */
export async function POST(request: Request) {
  if (!verifyWebhookSecret(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized webhook' }, { status: 401 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const events = Array.isArray(body) ? body : [body];
  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  let suppressed = 0;
  for (const ev of events) {
    const email = normalizeEmail(ev?.email || ev?.recipient);
    const eventKey = String(ev?.event || ev?.type || '').toLowerCase().replace(/\s+/g, '_');
    const reason = EVENT_TO_REASON[eventKey];
    if (!email || !reason) continue;

    await adminClient.from('email_suppressions').upsert(
      {
        email,
        reason,
        provider: 'brevo',
        provider_event_id: ev?.id ? String(ev.id) : null,
        suppressed_at: new Date().toISOString(),
        metadata: { event: eventKey, messageId: ev?.['message-id'] || ev?.messageId || null },
      },
      { onConflict: 'email' }
    );

    // Stop retries for any pending/failed emails queued to this suppressed recipient
    await adminClient
      .from('email_delivery_logs')
      .update({ status: 'suppressed', next_retry_at: null, last_error: `Provider event: ${eventKey}` })
      .eq('recipient_email', email)
      .in('status', ['pending', 'failed']);

    suppressed++;
  }

  return NextResponse.json({ success: true, processed: events.length, suppressed });
}

