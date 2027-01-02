import { NextResponse } from 'next/server';
import { cleanupExpiredStories } from '@/features/stories/actions/stories';
import { isValidCronAuthorization } from '@/features/code-arena/lib/cronFinalizeBattles';

export async function GET(request: Request) {
  if (!isValidCronAuthorization(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized CRON access' }, { status: 401 });
  }

  console.log('Cron Job: Triggering expired stories database & storage cleanup...');
  const result = await cleanupExpiredStories();

  if (!result.success) {
    return NextResponse.json({ 
      status: 'error', 
      message: result.error || 'Cleanup execution failed' 
    }, { status: 500 });
  }

  return NextResponse.json({ 
    status: 'success', 
    message: 'Expired stories and related storage media cleaned up successfully.' 
  });
}
