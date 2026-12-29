import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { isValidCronAuthorization } from '@/features/code-arena/lib/cronFinalizeBattles';
import { processWeeklySummaryBatch } from '@/lib/email/service';

export const dynamic = 'force-dynamic';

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

  const summary = await processWeeklySummaryBatch({
    adminClient,
    limit,
    ignoreScheduleWindow: force,
  });

  console.log('[WEEKLY EMAIL CRON]', JSON.stringify(summary));
  return NextResponse.json(summary);
}

