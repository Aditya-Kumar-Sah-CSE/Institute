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

  useEffect(() => {
    if (!battleId || battleStatus === 'COMPLETED' || battleStatus === 'CANCELLED') {
      setStatus('fallback');
      return;
    }

    const supabase = createClient();
    const coalescer = createDebouncedRealtimeTrigger(
      () => onRefreshRef.current(),
      HOST_REALTIME_DEBOUNCE_MS
    );

    setStatus('connecting');
    const channel = supabase
      .channel(`battle-host-rt:${battleId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battles', filter: `id=eq.${battleId}` },
        () => coalescer.trigger()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battle_participants', filter: `battle_id=eq.${battleId}` },
        () => coalescer.trigger()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_submissions', filter: `battle_id=eq.${battleId}` },
        () => coalescer.trigger()
      )
      .subscribe((subStatus) => {
        if (subStatus === 'SUBSCRIBED') {
          setStatus('live');
        } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT' || subStatus === 'CLOSED') {
          setStatus('fallback');
        }
      });

    return () => {
      coalescer.cancel();
      void supabase.removeChannel(channel);
    };
  }, [battleId, battleStatus]);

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

  useEffect(() => {
    if (!battleId || battleStatus === 'COMPLETED' || battleStatus === 'CANCELLED') {
      setStatus('fallback');
      return;
    }

    const supabase = createClient();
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

    const dispatchScopes = (scopes: BattleRealtimeScope[]) => {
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
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_battles',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus,
              isHost,
            })
          )
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_submissions', filter: `battle_id=eq.${battleId}` },
        (payload) =>
          dispatchScopes(
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_submissions',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus,
              isHost,
            })
          )
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battle_participants', filter: `battle_id=eq.${battleId}` },
        (payload) =>
          dispatchScopes(
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_battle_participants',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus,
              isHost,
            })
          )
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coding_battle_final_standings', filter: `battle_id=eq.${battleId}` },
        (payload) =>
          dispatchScopes(
            classifyArenaRealtimeEvent({
              envelope: {
                table: 'coding_battle_final_standings',
                eventType: payload.eventType,
                newRow: payload.new as Record<string, any>,
                oldRow: payload.old as Record<string, any>,
              },
              battleId,
              currentUserId,
              battleStatus,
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
      battleTrigger.cancel();
      subTrigger.cancel();
      standingsTrigger.cancel();
      void supabase.removeChannel(channel);
    };
  }, [battleId, currentUserId, battleStatus, isHost]);

  return status;
}

