import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { getOrSyncLeetCodeDailyProblem } from '@/lib/coding-platforms/leetcode-daily';

export async function GET() {
  try {
    const { supabase, user } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json(
        { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
        { status: 401 }
      );
    }

    const adminClient = (await getOptionalAdminClient()) || supabase;
    const daily = await getOrSyncLeetCodeDailyProblem({
      adminClient,
      userId: user.id,
    });

    if (!daily) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'POTD_UNAVAILABLE',
            message: 'LeetCode Problem of the Day is temporarily unavailable.',
          },
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      { success: true, data: daily },
      {
        headers: {
          'Cache-Control': 'private, max-age=120',
        },
      }
    );
  } catch (err) {
    console.error('[LEETCODE DAILY API ERROR]', err);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Failed to load LeetCode Problem of the Day.',
        },
      },
      { status: 500 }
    );
  }
}
