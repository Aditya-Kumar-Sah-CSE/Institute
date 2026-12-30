import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { isValidCronAuthorization } from '@/features/code-arena/lib/cronFinalizeBattles';
import {
  maybeSendCronFailureAlert,
  processWeeklySummaryBatch,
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
  const limit = Number.parseInt(searchParams.get('limit') || '60', 10) || 60;
  const force = searchParams.get('force') === 'true';
  const isVercelCron = request.headers.get('user-agent') === 'vercel-cron/1.0' || Boolean(request.headers.get('ce-vssschedulename'));
  const triggerSource = searchParams.get('source') || (force ? 'manual' : isVercelCron ? 'vercel_schedule' : 'schedule');

  try {
    const summary = await processWeeklySummaryBatch({
      adminClient,
      limit,
      ignoreScheduleWindow: force,
    });

    await recordCronExecutionAudit(adminClient, summary, { triggerSource });
    if (summary.finalStatus === 'failed') {
      await maybeSendCronFailureAlert(adminClient, summary);
    }

    console.log('[WEEKLY EMAIL CRON]', JSON.stringify(summary));
    return NextResponse.json(summary, { status: summary.success ? 200 : 500 });
  } catch (err) {
    const nowIso = new Date().toISOString();
    const errorMsg = err instanceof Error ? err.message.slice(0, 300) : 'Unexpected weekly cron error';
    const failSummary = {
      success: false,
      executionId: crypto.randomUUID(),
      type: 'weekly_summary' as const,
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
    console.error('[WEEKLY EMAIL CRON ERROR]', JSON.stringify(failSummary));
    return NextResponse.json(failSummary, { status: 500 });
  }
}

