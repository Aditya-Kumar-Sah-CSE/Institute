import { NextResponse } from 'next/server';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { isValidCronAuthorization } from '@/features/code-arena/lib/cronFinalizeBattles';
import { runIncrementalPlatformSyncBatch } from '@/lib/coding-platforms/syncService';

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
  const limit = Number.parseInt(searchParams.get('limit') || '20', 10) || 20;

  const summary = await runIncrementalPlatformSyncBatch({ adminClient, limit });
  return NextResponse.json(summary);
}

