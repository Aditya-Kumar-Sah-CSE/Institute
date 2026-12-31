import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { isValidCronAuthorization } from '@/features/code-arena/lib/cronFinalizeBattles';
import {
  maybeSendCronFailureAlert,
  processRetryQueueBatch,
  recordCronExecutionAudit,
} from '@/lib/email/service';

export const dynamic = 'force-dynamic';
export const maxDuration = 180;

export async function GET(request: Request) {
  if (!isValidCronAuthorization(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: 'Unauthorized CRON access' }, { status: 401 });
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const { searchParams } = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') || '100', 10) || 100));
  const isVercelCron = request.headers.get('user-agent') === 'vercel-cron/1.0' || Boolean(request.headers.get('ce-vssschedulename'));
  const triggerSource = searchParams.get('source') || (isVercelCron ? 'vercel_schedule' : 'retry_schedule');

  try {
    const summary = await processRetryQueueBatch({ adminClient, limit });

    await recordCronExecutionAudit(adminClient, summary, { triggerSource });
    if (summary.finalStatus === 'failed') {
      await maybeSendCronFailureAlert(adminClient, summary);
    }

    console.log('[EMAIL RETRY CRON]', JSON.stringify(summary));
    return NextResponse.json(summary, { status: summary.success ? 200 : 500 });
  } catch (err) {
    const nowIso = new Date().toISOString();
    const errorMsg = err instanceof Error ? err.message.slice(0, 300) : 'Unexpected email retry error';
    const failSummary = {
      success: false,
      executionId: crypto.randomUUID(),
      type: 'retry_queue' as const,
      dateKeyIst: nowIso.slice(0, 10),
      scheduledAtIst: nowIso,
      startedAt: nowIso,
      completedAt: nowIso,
      durationMs: 0,
      eligibleCount: 0,
      scanned: 0,
      sent: 0,
      failed: 1,
      permanentFailed: 0,
      skipped: 0,
      suppressed: 0,
      duplicates: 0,
      retryCount: 0,
      finalStatus: 'failed' as const,
      failureReason: errorMsg,
      reason: errorMsg,
    };
    await recordCronExecutionAudit(adminClient, failSummary, { triggerSource });
    await maybeSendCronFailureAlert(adminClient, failSummary);
    console.error('[EMAIL RETRY CRON ERROR]', JSON.stringify(failSummary));
    return NextResponse.json(failSummary, { status: 500 });
  }
}

