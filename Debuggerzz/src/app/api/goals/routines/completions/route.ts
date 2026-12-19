import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const daysParam = searchParams.get('days');

  if (daysParam) {
    const days = Math.min(90, Math.max(1, Number.parseInt(daysParam, 10) || 7));
    const endDate = new Date();
    const startDate = new Date(endDate);
    startDate.setDate(endDate.getDate() - (days - 1));
    const startStr = startDate.toISOString().split('T')[0];

    const { data, error } = await supabase
      .from('daily_routine_completions')
      .select('completed_date, task_id, status')
      .eq('user_id', user.id)
      .gte('completed_date', startStr)
      .eq('status', 'completed');

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    const countsByDate = new Map<string, number>();
    for (const row of data || []) {
      const d = String((row as any).completed_date || '').slice(0, 10);
      if (d) countsByDate.set(d, (countsByDate.get(d) || 0) + 1);
    }

    const series: { date: string; count: number }[] = [];
    for (let i = 0; i < days; i++) {
      const cur = new Date(startDate);
      cur.setDate(startDate.getDate() + i);
      const key = cur.toISOString().split('T')[0];
      series.push({ date: key, count: countsByDate.get(key) || 0 });
    }

    return NextResponse.json({ days: series });
  }

  const dateStr = searchParams.get('date') || new Date().toISOString().split('T')[0];

  const { data, error } = await supabase
    .from('daily_routine_completions')
    .select('*')
    .eq('user_id', user.id)
    .eq('completed_date', dateStr);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ completions: data || [] });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { task_id, task_name, date, action, status } = await request.json();
    const targetDate = date || new Date().toISOString().split('T')[0];

    const { data: profile } = await supabase
      .from('profiles')
      .select('institution_id')
      .eq('id', user.id)
      .single();

    if (action === 'delete') {
      const { error } = await supabase
        .from('daily_routine_completions')
        .delete()
        .eq('user_id', user.id)
        .eq('task_id', task_id)
        .eq('completed_date', targetDate);

      if (error) throw error;
      return NextResponse.json({ success: true });
    }

    // Upsert completion or skip status
    const targetStatus = status || 'completed'; // 'completed' or 'skipped'
    const { data, error } = await supabase
      .from('daily_routine_completions')
      .upsert({
        user_id: user.id,
        institution_id: profile?.institution_id || null,
        task_id,
        task_name,
        completed_date: targetDate,
        status: targetStatus
      }, {
        onConflict: 'user_id, task_id, completed_date'
      })
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json({ completion: data });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
