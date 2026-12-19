'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  ARENA_REALTIME_DEBOUNCE_MS,
  classifyArenaRealtimeEvent,
  createDebouncedRealtimeTrigger,
  HOST_REALTIME_DEBOUNCE_MS,
  type BattleRealtimeConnectionStatus,
  type BattleRealtimeScope,
} from '../lib/battleRealtime';
import { createEventDeduper } from '../lib/battleStateMachine';

/**
 * Independent WebSocket subscription for Battle Creators / Authorized Hosts.
 * Never consumes raw WAL rows as authoritative rankings — only triggers debounced
 * fetches against the host-authorized `/api/coding/battles/[id]/host-dashboard` endpoint.
 */
export function useBattleHostRealtime(args: {
  battleId?: string | null;
  battleStatus?: string | null;
  onRefresh: () => void;
}): BattleRealtimeConnectionStatus {
  const { battleId, battleStatus, onRefresh } = args;
  const [status, setStatus] = useState<BattleRealtimeConnectionStatus>('connecting');
  const onRefreshRef = useRef(onRefresh);
  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  const battleStatusRef = useRef(battleStatus);
  useEffect(() => {
    battleStatusRef.current = battleStatus;
  }, [battleStatus]);

  useEffect(() => {
    if (!battleId || battleStatus === 'COMPLETED' || battleStatus === 'CANCELLED') {
      setStatus('fallback');
      return;
    }

    const supabase = createClient();
    const deduper = createEventDeduper(650);
    const coalescer = createDebouncedRealtimeTrigger(
      () => onRefreshRef.current(),
      HOST_REALTIME_DEBOUNCE_MS
    );

    const triggerIfUnique = (table: string, payload: any) => {
      const fingerprint = `${table}:${payload.eventType}:${payload.new?.id || payload.new?.student_id || payload.old?.id || ''}:${payload.new?.status || ''}:${payload.new?.updated_at || payload.new?.last_activity_at || ''}`;
      if (deduper.shouldProcess(fingerprint)) {
        coalescer.trigger();
      }
    };

    setStatus('connecting');
    const channel = supabase
      .channel(`battle-host-rt:${battleId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battles', filter: `id=eq.${battleId}` },
        (payload) => triggerIfUnique('coding_battles', payload)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battle_participants', filter: `battle_id=eq.${battleId}` },
        (payload) => triggerIfUnique('coding_battle_participants', payload)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_submissions', filter: `battle_id=eq.${battleId}` },
        (payload) => triggerIfUnique('coding_submissions', payload)
      )
      .subscribe((subStatus) => {
        if (subStatus === 'SUBSCRIBED') {
          setStatus('live');
        } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
          setStatus('fallback');
        }
      });

    return () => {
      deduper.clear();
      coalescer.cancel();
      void supabase.removeChannel(channel);
    };
  }, [battleId, battleStatus === 'COMPLETED' || battleStatus === 'CANCELLED']);

  return status;
}

/**
 * Independent WebSocket subscription for Lobby / Live Battle Arena participants.
 * Listens for battle lifecycle changes (`LOBBY -> LIVE -> FINALIZING -> COMPLETED`)
 * and user-owned judging updates while strictly isolating peer standings until finalized.
 */
export function useBattleArenaRealtime(args: {
  battleId?: string | null;
  currentUserId?: string | null;
  battleStatus?: string | null;
  isHost: boolean;
  onBattleStateChange: () => void;
  onOwnSubmissionChange: () => void;
  onStandingsUnlocked: () => void;
}): BattleRealtimeConnectionStatus {
  const {
    battleId,
    currentUserId,
    battleStatus,
    isHost,
    onBattleStateChange,
    onOwnSubmissionChange,
    onStandingsUnlocked,
  } = args;
  const [status, setStatus] = useState<BattleRealtimeConnectionStatus>('connecting');

  const battleStatusRef = useRef(battleStatus);
  useEffect(() => {
    battleStatusRef.current = battleStatus;
  }, [battleStatus]);

  const handlersRef = useRef({
    onBattleStateChange,
    onOwnSubmissionChange,
    onStandingsUnlocked,
  });
  useEffect(() => {
    handlersRef.current = {
      onBattleStateChange,
      onOwnSubmissionChange,
      onStandingsUnlocked,
    };
  }, [onBattleStateChange, onOwnSubmissionChange, onStandingsUnlocked]);

  const isTerminal = battleStatus === 'COMPLETED' || battleStatus === 'CANCELLED';

  useEffect(() => {
    if (!battleId || isTerminal) {
      setStatus('fallback');
      return;
    }

    const supabase = createClient();
    const deduper = createEventDeduper(750);
    const battleTrigger = createDebouncedRealtimeTrigger(
      () => handlersRef.current.onBattleStateChange(),
      ARENA_REALTIME_DEBOUNCE_MS
    );
    const subTrigger = createDebouncedRealtimeTrigger(
      () => handlersRef.current.onOwnSubmissionChange(),
      ARENA_REALTIME_DEBOUNCE_MS
    );
    const standingsTrigger = createDebouncedRealtimeTrigger(
      () => handlersRef.current.onStandingsUnlocked(),
      650
    );

    const dispatchScopes = (table: string, payload: any, scopes: BattleRealtimeScope[]) => {
      if (scopes.length === 0) return;
      const fingerprint = `${table}:${payload.eventType}:${scopes.join(',')}:${payload.new?.id || payload.new?.student_id || payload.old?.id || ''}:${payload.new?.status || ''}:${payload.new?.updated_at || payload.new?.last_activity_at || ''}`;
      if (!deduper.shouldProcess(fingerprint)) return;

      if (scopes.includes('battle_state')) battleTrigger.trigger();
      if (scopes.includes('own_submission')) subTrigger.trigger();
      if (scopes.includes('own_participant')) battleTrigger.trigger();
      if (scopes.includes('standings_unlocked')) standingsTrigger.trigger();
    };

    setStatus('connecting');
    const channel = supabase
      .channel(`battle-arena-rt:${battleId}:${currentUserId || 'anon'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battles', filter: `id=eq.${battleId}` },
        (payload) =>
          dispatchScopes(
            'coding_battles',
            payload,
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_battles',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus: battleStatusRef.current,
              isHost,
            })
          )
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_submissions', filter: `battle_id=eq.${battleId}` },
        (payload) =>
          dispatchScopes(
            'coding_submissions',
            payload,
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_submissions',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus: battleStatusRef.current,
              isHost,
            })
          )
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battle_participants', filter: `battle_id=eq.${battleId}` },
        (payload) =>
          dispatchScopes(
            'coding_battle_participants',
            payload,
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_battle_participants',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus: battleStatusRef.current,
              isHost,
            })
          )
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battle_final_standings', filter: `battle_id=eq.${battleId}` },
        (payload) =>
          dispatchScopes(
            'coding_battle_final_standings',
            payload,
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_battle_final_standings',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus: battleStatusRef.current,
              isHost,
            })
          )
      )
      .subscribe((subStatus) => {
        if (subStatus === 'SUBSCRIBED') {
          setStatus('live');
        } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
          setStatus('fallback');
        }
      });

    return () => {
      deduper.clear();
      battleTrigger.cancel();
      subTrigger.cancel();
      standingsTrigger.cancel();
      void supabase.removeChannel(channel);
    };
  }, [battleId, currentUserId, isTerminal, isHost]);

  return status;
}

