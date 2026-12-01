import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/super-admin';
import { NPTELSyncService, NptelDeadlineAlertService } from '@/features/nptel/service';

export async function POST() {
  try {
    await requireAdmin();
    const results = await new NPTELSyncService().syncActiveCourses();
    const alerts = await new NptelDeadlineAlertService().generate();
    return NextResponse.json({ results, alerts });
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 500;
    return NextResponse.json(
      { error: err?.message || 'NPTEL sync failed', code: err?.code || 'INTERNAL_ERROR' },
      { status }
    );
  }
}
