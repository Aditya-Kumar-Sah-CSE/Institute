import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { finalizeBattleIfEligible } from '@/features/code-arena/lib/battleFinalizer';
import {
  isValidCronAuthorization,
  runFinalizeBattlesCron,
} from '@/features/code-arena/lib/cronFinalizeBattles';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization');
  if (!isValidCronAuthorization(authHeader, process.env.CRON_SECRET)) {
    return NextResponse.json({ success: false, error: 'Unauthorized CRON access' }, { status: 401 });
  }

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) {
    return NextResponse.json({ success: false, error: 'Admin client unavailable' }, { status: 500 });
  }

  const summary = await runFinalizeBattlesCron({
    adminClient,
    finalizeBattle: finalizeBattleIfEligible,
  });

  if (summary.queryError) {
    return NextResponse.json(
      {
        success: false,
        error: summary.queryError,
        server_now: summary.server_now,
      },
      { status: 500 }
    );
  }

  if (summary.failed > 0) {
    return NextResponse.json(summary, { status: 500 });
  }

  return NextResponse.json(summary);
}

