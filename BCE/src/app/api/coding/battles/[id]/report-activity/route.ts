import { NextResponse } from 'next/server';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { getBattleViolationThreshold, hydrateBattleConfig } from '@/features/code-arena/lib/battleConfig';
import { invalidateBattleLeaderboardCache } from '@/features/code-arena/lib/battleService';
import {
  createViolationBurstDeduper,
  deriveParticipantAntiCheatStatus,
  isAntiCheatEventEnabledForConfig,
  mapAntiCheatEventType,
} from '@/features/code-arena/lib/battleAntiCheat';

const serverDeduperByActor = new Map<string, ReturnType<typeof createViolationBurstDeduper>>();

function getActorDeduper(key: string) {
  let deduper = serverDeduperByActor.get(key);
  if (!deduper) {
    deduper = createViolationBurstDeduper(1800);
    serverDeduperByActor.set(key, deduper);
    if (serverDeduperByActor.size > 2000) {
      const oldestKey = serverDeduperByActor.keys().next().value;
      if (oldestKey) serverDeduperByActor.delete(oldestKey);
    }
  }
  return deduper;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await getCodeArenaActor();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const mappedEvent = mapAntiCheatEventType(body?.eventType);
    if (!mappedEvent) {
      return NextResponse.json({ error: 'Invalid event type' }, { status: 400 });
    }

    const detail = String(body?.detail || '').slice(0, 180);
    const clientEventId = typeof body?.eventId === 'string' ? body.eventId.slice(0, 64) : null;
    const adminClient = await getOptionalAdminClient();
    if (!adminClient) {
      return NextResponse.json({ error: 'Server configuration unavailable' }, { status: 500 });
    }

    const { data: rawBattle } = await adminClient
      .from('coding_battles')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!rawBattle || (rawBattle.status !== 'LIVE' && rawBattle.status !== 'FINALIZING')) {
      return NextResponse.json({ error: 'Battle is not active' }, { status: 400 });
    }

    const battle = hydrateBattleConfig(rawBattle);
    const antiCheat = battle.anti_cheat_config;
    const threshold = getBattleViolationThreshold(antiCheat);

    const { data: existingParticipant, error: participantFetchErr } = await adminClient
      .from('coding_battle_participants')
      .select('student_id, suspicious_paste_count, tab_switch_count, focus_loss_count, devtools_count, suspicious_log, is_flagged, last_activity_at')
      .eq('battle_id', id)
      .eq('student_id', user.id)
      .maybeSingle();

    if (participantFetchErr || !existingParticipant) {
      return NextResponse.json({ error: 'Participant not found in this battle' }, { status: 404 });
    }

    const currentSummary = deriveParticipantAntiCheatStatus({
      participant: existingParticipant,
      config: antiCheat,
    });

    if (!isAntiCheatEventEnabledForConfig(mappedEvent, antiCheat)) {
      return NextResponse.json({
        success: true,
        ignored: true,
        data: {
          suspicious_paste_count: currentSummary.counts.paste,
          tab_switch_count: currentSummary.counts.tabSwitch,
          focus_loss_count: currentSummary.counts.focusLoss,
          devtools_count: currentSummary.counts.devtools,
          total_violations: currentSummary.totalViolations,
          is_flagged: currentSummary.isFlagged,
          is_disqualified: currentSummary.isDisqualified,
          anti_cheat_status: currentSummary.status,
          threshold,
          warning_threshold: currentSummary.warningThreshold,
          suspicious_log: existingParticipant.suspicious_log || [],
        },
      });
    }

    // Server-authoritative deduplication: prevent duplicate event retries or simultaneous blur+visibility bursts
    const actorDeduper = getActorDeduper(`${id}:${user.id}`);
    const dedupeCheck = actorDeduper.shouldRecord({
      eventType: mappedEvent,
      eventId: clientEventId,
    });

    // Also guard against multi-instance serverless duplicates using persisted last_activity_at for rapid non-paste attention shifts
    const lastTs = existingParticipant.last_activity_at
      ? new Date(existingParticipant.last_activity_at).getTime()
      : 0;
    const withinDbAttentionBurst =
      (mappedEvent === 'TAB_SWITCH' || mappedEvent === 'FOCUS_LOSS' || mappedEvent === 'FULLSCREEN_EXIT') &&
      Number.isFinite(lastTs) &&
      lastTs > 0 &&
      Date.now() - lastTs < 1200 &&
      Array.isArray(existingParticipant.suspicious_log) &&
      existingParticipant.suspicious_log.some((entry: string) =>
        entry.includes('TAB_SWITCH') || entry.includes('FOCUS_LOSS') || entry.includes('FULLSCREEN_EXIT')
      );

    if (!dedupeCheck.allowed || withinDbAttentionBurst) {
      return NextResponse.json({
        success: true,
        deduplicated: true,
        data: {
          suspicious_paste_count: currentSummary.counts.paste,
          tab_switch_count: currentSummary.counts.tabSwitch,
          focus_loss_count: currentSummary.counts.focusLoss,
          devtools_count: currentSummary.counts.devtools,
          total_violations: currentSummary.totalViolations,
          is_flagged: currentSummary.isFlagged,
          is_disqualified: currentSummary.isDisqualified,
          anti_cheat_status: currentSummary.status,
          threshold,
          warning_threshold: currentSummary.warningThreshold,
          suspicious_log: existingParticipant.suspicious_log || [],
        },
      });
    }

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
      const mergedLog = [...(existingParticipant.suspicious_log || []).slice(-49), logEntry];
      const summary = deriveParticipantAntiCheatStatus({
        participant: { ...row, suspicious_log: mergedLog },
        config: antiCheat,
      });
      if (summary.isFlagged) invalidateBattleLeaderboardCache(id);
      return NextResponse.json({
        success: true,
        data: {
          suspicious_paste_count: row.suspicious_paste_count,
          tab_switch_count: row.tab_switch_count,
          focus_loss_count: row.focus_loss_count,
          devtools_count: row.devtools_count,
          total_violations: row.total_violations,
          is_flagged: summary.isFlagged,
          is_disqualified: summary.isDisqualified,
          anti_cheat_status: summary.status,
          threshold,
          warning_threshold: summary.warningThreshold,
          suspicious_log: mergedLog,
        },
      });
    }

    // Fallback when Migration 157 RPC is not yet deployed
    let pasteCount = Number(existingParticipant.suspicious_paste_count || 0);
    let tabSwitchCount = Number(existingParticipant.tab_switch_count || 0);
    let focusLossCount = Number(existingParticipant.focus_loss_count || 0);
    let devtoolsCount = Number(existingParticipant.devtools_count || 0);

    if (mappedEvent === 'PASTE') pasteCount += 1;
    if (mappedEvent === 'TAB_SWITCH') tabSwitchCount += 1;
    if (mappedEvent === 'FOCUS_LOSS' || mappedEvent === 'FULLSCREEN_EXIT') focusLossCount += 1;
    if (mappedEvent === 'DEVTOOLS') devtoolsCount += 1;

    const totalViolations = pasteCount + tabSwitchCount + focusLossCount + devtoolsCount;
    const isFlagged = Boolean(existingParticipant.is_flagged) || totalViolations >= threshold;
    const updatedLog = [...(existingParticipant.suspicious_log || []).slice(-49), logEntry];

    const { error: updateErr } = await adminClient
      .from('coding_battle_participants')
      .update({
        suspicious_paste_count: pasteCount,
        tab_switch_count: tabSwitchCount,
        focus_loss_count: focusLossCount,
        devtools_count: devtoolsCount,
        suspicious_log: updatedLog,
        is_flagged: isFlagged,
        last_activity_at: timestamp,
      })
      .eq('battle_id', id)
      .eq('student_id', user.id);

    if (updateErr) {
      return NextResponse.json({ error: 'Failed to update anti-cheat logs' }, { status: 500 });
    }

    const summary = deriveParticipantAntiCheatStatus({
      participant: {
        suspicious_paste_count: pasteCount,
        tab_switch_count: tabSwitchCount,
        focus_loss_count: focusLossCount,
        devtools_count: devtoolsCount,
        suspicious_log: updatedLog,
        is_flagged: isFlagged,
      },
      config: antiCheat,
    });

    if (summary.isFlagged) invalidateBattleLeaderboardCache(id);

    return NextResponse.json({
      success: true,
      data: {
        suspicious_paste_count: pasteCount,
        tab_switch_count: tabSwitchCount,
        focus_loss_count: focusLossCount,
        devtools_count: devtoolsCount,
        total_violations: totalViolations,
        is_flagged: summary.isFlagged,
        is_disqualified: summary.isDisqualified,
        anti_cheat_status: summary.status,
        threshold,
        warning_threshold: summary.warningThreshold,
        suspicious_log: updatedLog,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal error' }, { status: 500 });
  }
}
