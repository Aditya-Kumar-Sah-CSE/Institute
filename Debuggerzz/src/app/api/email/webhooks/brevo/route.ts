import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { checkRateLimitByTier } from '@/lib/rate-limit';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { DEFAULT_EMAIL_TIMEZONE, getLocalDateKey, normalizeEmail } from '@/lib/email/config';
import {
  buildBrevoEventDedupKey,
  classifyBrevoSourceAttribution,
  normalizeBrevoEventType,
  parseBrevoEventTimestamp,
  toUtcDateKey,
  type NormalizedBrevoEventType,
} from '@/lib/email/brevoClient';

const SUPPRESS_EVENT_TO_REASON: Partial<
  Record<
    NormalizedBrevoEventType,
    'hard_bounce' | 'soft_bounce_limit' | 'complaint' | 'blocked' | 'invalid_email' | 'unsubscribed'
  >
> = {
  hard_bounce: 'hard_bounce',
  invalid_email: 'invalid_email',
  blocked: 'blocked',
  spam: 'complaint',
  unsubscribed: 'unsubscribed',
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
 * Real-time Brevo transactional webhook receiver.
 * Handles delivered, opened, clicked, hardBounce, softBounce, blocked, spam,
 * invalid, error, deferred, request, and unsubscribed events idempotently.
 */
export async function POST(request: Request) {
  if (!verifyWebhookSecret(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized webhook' }, { status: 401 });
  }

  const rl = checkRateLimitByTier('brevo_webhook:global', 'standard');
  if (!rl.success) {
    return NextResponse.json({ success: false, error: 'Rate limit exceeded' }, { status: 429 });
  }

  const declaredLen = Number.parseInt(request.headers.get('content-length') || '0', 10);
  if (Number.isFinite(declaredLen) && declaredLen > 1_048_576) {
    return NextResponse.json({ success: false, error: 'Webhook payload too large' }, { status: 413 });
  }

  let body: any;
  try {
    const rawText = await request.text();
    if (rawText.length > 1_048_576) {
      return NextResponse.json({ success: false, error: 'Webhook payload too large' }, { status: 413 });
    }
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const events = (Array.isArray(body) ? body : [body]).slice(0, 200);
  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  // Batch lookup matching app delivery logs by message-id for accurate source attribution
  const messageIds = Array.from(
    new Set(
      events
        .map((ev) => String(ev?.['message-id'] || ev?.messageId || '').trim())
        .filter(Boolean)
    )
  );
  const appMsgTypeMap = new Map<string, string>();
  for (let i = 0; i < messageIds.length; i += 200) {
    const chunk = messageIds.slice(i, i + 200);
    const { data: logs } = await adminClient
      .from('email_delivery_logs')
      .select('provider_message_id, notification_type')
      .in('provider_message_id', chunk);
    for (const l of logs || []) {
      if (l.provider_message_id) {
        appMsgTypeMap.set(String(l.provider_message_id), String(l.notification_type || ''));
      }
    }
  }

  const webhookRows = [];
  let suppressed = 0;
  let duplicatesSkipped = 0;
  let storedEvents = 0;

  for (const ev of events) {
    const email = normalizeEmail(ev?.email || ev?.recipient);
    const eventType = normalizeBrevoEventType(ev?.event || ev?.type);
    if (!email || !eventType) continue;

    const occurred = parseBrevoEventTimestamp(ev);
    const occurredAtIso = occurred.toISOString();
    const messageId = String(ev?.['message-id'] || ev?.messageId || '').trim() || null;
    const providerEventId = ev?.id ? String(ev.id) : null;
    const linkUrl = ev?.link ? String(ev.link).slice(0, 500) : null;
    const tag = Array.isArray(ev?.tags)
      ? ev.tags.join(',')
      : ev?.tag
        ? String(ev.tag)
        : null;
    const subject = ev?.subject ? String(ev.subject).slice(0, 200) : null;

    webhookRows.push({
      event_dedup_key: buildBrevoEventDedupKey({
        messageId,
        eventType,
        recipientEmail: email,
        occurredAtIso,
        providerEventId,
        linkUrl,
      }),
      brevo_event_id: providerEventId,
      message_id: messageId,
      event_type: eventType,
      recipient_email: email,
      source_attribution: classifyBrevoSourceAttribution({
        messageId,
        tag,
        subject,
        appNotificationType: messageId ? appMsgTypeMap.get(messageId) || null : null,
      }),
      tag,
      reason: ev?.reason ? String(ev.reason).slice(0, 300) : null,
      link_url: linkUrl,
      occurred_at: occurredAtIso,
      occurred_date_utc: toUtcDateKey(occurred),
      occurred_date_ist: getLocalDateKey(occurred, DEFAULT_EMAIL_TIMEZONE),
      ingest_source: 'webhook',
      raw_payload: {
        subject,
        eventRaw: String(ev?.event || ev?.type || '').slice(0, 60),
      },
    });

    // Only permanent delivery failures suppress future sends (single soft_bounce is tracked, not suppressed)
    const suppressReason = SUPPRESS_EVENT_TO_REASON[eventType];
    if (suppressReason) {
      await adminClient.from('email_suppressions').upsert(
        {
          email,
          reason: suppressReason,
          provider: 'brevo',
          provider_event_id: providerEventId,
          suppressed_at: new Date().toISOString(),
          metadata: { event: eventType, messageId },
        },
        { onConflict: 'email' }
      );

      // Stop retries for any pending/failed emails queued to this suppressed recipient
      await adminClient
        .from('email_delivery_logs')
        .update({ status: 'suppressed', next_retry_at: null, last_error: `Provider event: ${eventType}` })
        .eq('recipient_email', email)
        .in('status', ['pending', 'failed']);

      suppressed++;
    }
  }

  // Persist idempotently in brevo_webhook_events (never crashes pre-migration 169)
  let eventStoragePending = false;
  if (webhookRows.length > 0) {
    const { error: insertErr, count } = await adminClient
      .from('brevo_webhook_events')
      .upsert(webhookRows, {
        onConflict: 'event_dedup_key',
        ignoreDuplicates: true,
        count: 'exact',
      });
    if (insertErr) {
      if (insertErr.code === '42P01') {
        eventStoragePending = true;
      } else {
        console.warn('[BREVO WEBHOOK] Event store warning:', insertErr.message);
      }
    } else {
      storedEvents = Number(count ?? webhookRows.length);
      duplicatesSkipped = Math.max(0, webhookRows.length - storedEvents);
    }
  }

  return NextResponse.json({
    success: true,
    processed: events.length,
    storedEvents,
    duplicatesSkipped,
    suppressed,
    eventStoragePending: eventStoragePending || undefined,
  });
}
