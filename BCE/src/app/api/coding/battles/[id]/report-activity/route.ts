import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { getBattleViolationThreshold, hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';

const EVENT_TYPE_MAP: Record<string, 'PASTE' | 'TAB_SWITCH' | 'FOCUS_LOSS' | 'FULLSCREEN_EXIT' | 'DEVTOOLS'> = {
  paste: 'PASTE',
  tab_switch: 'TAB_SWITCH',
  focus_loss: 'FOCUS_LOSS',
  fullscreen_exit: 'FULLSCREEN_EXIT',
  devtools: 'DEVTOOLS',
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const rawEvent = String(body?.eventType || '').toLowerCase();
    const mappedEvent = EVENT_TYPE_MAP[rawEvent];
    if (!mappedEvent) {
      return NextResponse.json({ error: 'Invalid event type' }, { status: 400 });
    }

    const detail = String(body?.detail || '').slice(0, 180);
    const adminClient = await getOptionalAdminClient();
    if (!adminClient) {
      return NextResponse.json({ error: 'Server configuration unavailable' }, { status: 500 });
    }

    const { data: rawBattle } = await adminClient
      .from('coding_battles')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!rawBattle || (rawBattle.status !== 'LIVE' && rawBattle.status !== 'LOBBY')) {
      return NextResponse.json({ error: 'Battle is not active' }, { status: 400 });
    }

    const battle = hydrateBattleConfig(rawBattle);
    const antiCheat = battle.anti_cheat_config;
    if (!antiCheat.anti_cheat_enabled) {
      return NextResponse.json({
        success: true,
        ignored: true,
        data: { is_flagged: false, total_violations: 0 },
      });
    }

    // Ignore events explicitly disabled by battle creator configuration
    if (mappedEvent === 'PASTE' && !antiCheat.block_external_paste) {
      return NextResponse.json({ success: true, ignored: true });
    }
    if ((mappedEvent === 'TAB_SWITCH' || mappedEvent === 'FOCUS_LOSS') && !antiCheat.track_tab_switches) {
      return NextResponse.json({ success: true, ignored: true });
    }
    if (mappedEvent === 'FULLSCREEN_EXIT' && !antiCheat.fullscreen_required) {
      return NextResponse.json({ success: true, ignored: true });
    }

    const threshold = getBattleViolationThreshold(antiCheat);
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] ${mappedEvent}${detail ? `: ${detail}` : ''}`;

    // Prefer atomic Migration 157 PL/pgSQL RPC to prevent lost updates under concurrent events
    const rpcRes = await adminClient.rpc('report_coding_battle_activity', {
      p_battle_id: id,
      p_student_id: user.id,
      p_event_type: mappedEvent,
      p_log_entry: logEntry,
      p_flag_threshold: threshold,
    });

    if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
      const row = rpcRes.data[0];
      if (row.is_flagged) invalidateBattleLeaderboardCache(id);
      return NextResponse.json({
        success: true,
        data: {
          suspicious_paste_count: row.suspicious_paste_count,
          tab_switch_count: row.tab_switch_count,
          focus_loss_count: row.focus_loss_count,
          devtools_count: row.devtools_count,
          total_violations: row.total_violations,
          is_flagged: row.is_flagged,
          threshold,
        },
      });
    }

    // Fallback when Migration 157 RPC is not yet deployed
    const { data: participant, error: fetchErr } = await adminClient
      .from('coding_battle_participants')
      .select('suspicious_paste_count, tab_switch_count, focus_loss_count, devtools_count, suspicious_log, is_flagged')
      .eq('battle_id', id)
      .eq('student_id', user.id)
      .maybeSingle();

    if (fetchErr || !participant) {
      return NextResponse.json({ error: 'Participant not found in this battle' }, { status: 404 });
    }

    let pasteCount = Number(participant.suspicious_paste_count || 0);
    let tabSwitchCount = Number(participant.tab_switch_count || 0);
    let focusLossCount = Number(participant.focus_loss_count || 0);
    let devtoolsCount = Number(participant.devtools_count || 0);

    if (mappedEvent === 'PASTE') pasteCount += 1;
    if (mappedEvent === 'TAB_SWITCH') tabSwitchCount += 1;
    if (mappedEvent === 'FOCUS_LOSS' || mappedEvent === 'FULLSCREEN_EXIT') focusLossCount += 1;
    if (mappedEvent === 'DEVTOOLS') devtoolsCount += 1;

    const totalViolations = pasteCount + tabSwitchCount + focusLossCount + devtoolsCount;
    const isFlagged = Boolean(participant.is_flagged) || totalViolations >= threshold;
    const updatedLog = [...(participant.suspicious_log || []).slice(-49), logEntry];

    const { error: updateErr } = await adminClient
      .from('coding_battle_participants')
      .update({
        suspicious_paste_count: pasteCount,
        tab_switch_count: tabSwitchCount,
        focus_loss_count: focusLossCount,
        devtools_count: devtoolsCount,
        suspicious_log: updatedLog,
        is_flagged: isFlagged,
      })
      .eq('battle_id', id)
      .eq('student_id', user.id);

    if (updateErr) {
      return NextResponse.json({ error: 'Failed to update anti-cheat logs' }, { status: 500 });
    }

    if (isFlagged) invalidateBattleLeaderboardCache(id);

    return NextResponse.json({
      success: true,
      data: {
        suspicious_paste_count: pasteCount,
        tab_switch_count: tabSwitchCount,
        focus_loss_count: focusLossCount,
        devtools_count: devtoolsCount,
        total_violations: totalViolations,
        is_flagged: isFlagged,
        threshold,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}
