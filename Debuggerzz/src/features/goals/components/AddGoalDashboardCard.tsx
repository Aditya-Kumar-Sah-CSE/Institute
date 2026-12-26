'use client';

import React, { useState, useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Card from '@/components/ui/Card';
import { ArrowRight, BarChart3, CheckCircle2, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

const Modal = dynamic(() => import('@/components/ui/Modal'), { ssr: false });
import { usePremiumAlert } from '../hooks/usePremiumAlert';
import {
  getActiveRoutine,
  getDueRoutineTask,
  sortRoutinesByTime,
  timeSlotToMinutes,
  type RoutineSlot,
  type CompletionRecord,
} from '../utils/routineSelection';
import { fetchDeduplicated } from '../utils/fetchDeduplicated';

interface DailyCompletionPoint {
  date: string;
  count: number;
}

export default function AddGoalDashboardCard({
  initialRoutines,
  initialCompletions,
  initialHistoryDays,
}: {
  initialGoal?: any;
  initialActiveSession?: any;
  initialRoutines?: any[];
  initialCompletions?: any[];
  initialHistoryDays?: DailyCompletionPoint[];
}) {
  const { alert: premiumAlert, AlertComponent } = usePremiumAlert();
  const router = useRouter();
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Simple To-Do + Routine Task Form State
  const [taskName, setTaskName] = useState('');
  const [timeSlot, setTimeSlot] = useState('09:00');
  const [isSaving, setIsSaving] = useState(false);
  const [routines, setRoutines] = useState<any[]>(initialRoutines ?? []);
  const [completions, setCompletions] = useState<any[]>(initialCompletions ?? []);
  const [routineClock, setRoutineClock] = useState<Date | null>(null);
  const [routinesLoaded, setRoutinesLoaded] = useState(initialRoutines !== undefined);

  // Daily Analytics (Weekly 7D / Monthly 30D)
  const [reportRange, setReportRange] = useState<'7d' | '30d'>('7d');
  const [historyDays, setHistoryDays] = useState<DailyCompletionPoint[]>(initialHistoryDays ?? []);
  const [selectedBar, setSelectedBar] = useState<DailyCompletionPoint | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const hasHydrated =
      initialRoutines !== undefined &&
      initialCompletions !== undefined &&
      initialHistoryDays !== undefined;

    if (initialRoutines === undefined) {
      fetchDeduplicated('/api/goals/routines', 5000, { signal: controller.signal })
        .then(data => {
          if (data.routines) setRoutines(data.routines);
        })
        .catch(() => {})
        .finally(() => setRoutinesLoaded(true));
    }

    if (initialCompletions === undefined) {
      fetchDeduplicated('/api/goals/routines/completions', 5000, { signal: controller.signal })
        .then(data => {
          if (data.completions) setCompletions(data.completions);
        })
        .catch(() => {});
    }

    if (initialHistoryDays === undefined) {
      fetchDeduplicated('/api/goals/routines/completions?days=30', 10_000, { signal: controller.signal })
        .then(data => {
          if (Array.isArray(data.days)) setHistoryDays(data.days);
        })
        .catch(() => {});
    }

    if (hasHydrated) {
      return () => controller.abort();
    }

    return () => controller.abort();
  }, [initialRoutines, initialCompletions, initialHistoryDays]);

  useEffect(() => {
    const handleOpenModal = () => setIsModalOpen(true);
    window.addEventListener('open-goal-modal', handleOpenModal);
    return () => window.removeEventListener('open-goal-modal', handleOpenModal);
  }, []);

  useEffect(() => {
    const handleUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ source?: string }>)?.detail;
      if (detail?.source === 'dashboard-card') return;
      fetchDeduplicated('/api/goals/routines', 0)
        .then(data => {
          if (data.routines) setRoutines(data.routines);
        })
        .catch(() => {});
      fetchDeduplicated('/api/goals/routines/completions', 0)
        .then(data => {
          if (data.completions) setCompletions(data.completions);
        })
        .catch(() => {});
      fetchDeduplicated('/api/goals/routines/completions?days=30', 0)
        .then(data => {
          if (Array.isArray(data.days)) setHistoryDays(data.days);
        })
        .catch(() => {});
    };

    window.addEventListener('goal-update', handleUpdate);
    return () => window.removeEventListener('goal-update', handleUpdate);
  }, []);

  useEffect(() => {
    const updateClock = () => setRoutineClock(new Date());
    updateClock();
    const interval = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const handleOpenAddTask = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    setTaskName('');
    setTimeSlot(`${hh}:${mm}`);
    setIsModalOpen(true);
  };

  const handleAddTask = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = taskName.trim();
    if (!trimmed) return;

    setIsSaving(true);
    try {
      const nextList = [
        ...routines.map((r: any) => ({
          time_slot: r.time_slot,
          task_name: r.task_name,
        })),
        { time_slot: timeSlot || '09:00', task_name: trimmed },
      ]
        .filter(r => r.task_name?.trim())
        .sort((a, b) => a.time_slot.localeCompare(b.time_slot))
        .map((r, idx) => ({
          time_slot: r.time_slot,
          task_name: r.task_name,
          sort_order: idx,
        }));

      const res = await fetch('/api/goals/routines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ routines: nextList }),
      });
      const data = await res.json();
      if (res.ok) {
        setRoutines(data.routines || nextList);
        setIsModalOpen(false);
        setTaskName('');
        window.dispatchEvent(new CustomEvent('goal-update'));
        router.refresh();
      } else {
        premiumAlert(data?.error || 'Failed to add task.', 'Error', 'error');
      }
    } catch {
      premiumAlert('Failed to add task to routine.', 'Error', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleDoneOnDashboard = async (task: any, isCurrentlyDone: boolean) => {
    if (!task) return;
    const slotId = task.id || task.time_slot;
    const prevCompletions = completions;
    const prevHistory = historyDays;
    const todayKey = new Date().toISOString().split('T')[0];

    // Optimistic update for both today's completions & today's bar in chart
    if (isCurrentlyDone) {
      setCompletions(curr => curr.filter(c => c.task_id !== slotId));
    } else {
      setCompletions(curr => [
        ...curr.filter(c => c.task_id !== slotId),
        { task_id: slotId, task_name: task.task_name, status: 'completed' },
      ]);
    }
    setHistoryDays(curr => {
      if (!curr.length) return curr;
      return curr.map(pt =>
        pt.date === todayKey
          ? { ...pt, count: Math.max(0, pt.count + (isCurrentlyDone ? -1 : 1)) }
          : pt
      );
    });

    try {
      const res = await fetch('/api/goals/routines/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_id: slotId,
          task_name: task.task_name,
          date: todayKey,
          action: isCurrentlyDone ? 'delete' : 'create',
          status: 'completed',
        }),
      });
      if (res.ok) {
        window.dispatchEvent(new CustomEvent('goal-update', { detail: { source: 'dashboard-card' } }));
      } else {
        setCompletions(prevCompletions);
        setHistoryDays(prevHistory);
      }
    } catch {
      setCompletions(prevCompletions);
      setHistoryDays(prevHistory);
    }
  };

  const sortedRoutines = sortRoutinesByTime(routines as RoutineSlot[]);
  const dueTask = getDueRoutineTask(
    routines as RoutineSlot[],
    completions as CompletionRecord[]
  );
  const allRoutinesDone = routines.length > 0 && !dueTask;
  const displayedRoutine = dueTask || (routineClock ? getActiveRoutine(routines as RoutineSlot[], routineClock) : sortedRoutines[0] || null);
  const taskIdx = displayedRoutine ? sortedRoutines.indexOf(displayedRoutine) : -1;
  const nextRoutine = displayedRoutine && taskIdx >= 0 ? sortedRoutines[(taskIdx + 1) % sortedRoutines.length] : null;
  const routineStartMins = displayedRoutine ? timeSlotToMinutes(displayedRoutine.time_slot) : 0;
  const routineEndMins = nextRoutine ? timeSlotToMinutes(nextRoutine.time_slot) : routineStartMins;
  const routineEndComparable = routineEndMins <= routineStartMins ? routineEndMins + 1440 : routineEndMins;
  const routineDurationMins = displayedRoutine ? routineEndComparable - routineStartMins : 0;
  void routineDurationMins;
  const nowMins = routineClock ? routineClock.getHours() * 60 + routineClock.getMinutes() : null;
  const firstRoutineMins = sortedRoutines.length ? timeSlotToMinutes(sortedRoutines[0].time_slot) : 0;
  const isOvernightActive = Boolean(displayedRoutine && taskIdx === sortedRoutines.length - 1 && nowMins !== null && nowMins < firstRoutineMins);
  const comparableNowMins = nowMins === null ? null : isOvernightActive ? nowMins + 1440 : nowMins;
  const routineStatus = allRoutinesDone
    ? 'Completed'
    : !dueTask || comparableNowMins === null || comparableNowMins < routineStartMins
      ? 'Upcoming'
      : comparableNowMins >= routineStartMins && comparableNowMins < routineEndComparable
        ? 'Ongoing'
        : 'Overdue';

  const displayedSlotId = displayedRoutine ? ((displayedRoutine as any).id || displayedRoutine.time_slot) : null;
  const isDisplayedDone = Boolean(
    displayedSlotId &&
      completions.some(c => c.task_id === displayedSlotId && c.status === 'completed')
  );
  const todayCompletedCount = completions.filter(c => c.status === 'completed').length;

  const chartData = useMemo(() => {
    const sliceCount = reportRange === '7d' ? 7 : 30;
    const raw = historyDays.slice(-sliceCount);
    const maxCount = Math.max(1, ...raw.map(d => d.count));
    const totalDone = raw.reduce((acc, d) => acc + d.count, 0);
    return { bars: raw, maxCount, totalDone };
  }, [historyDays, reportRange]);

  return (
    <>
      <Card variant="glass" padding="lg" className="stat-card dashboard-primary-card dashboard-routine-card">
        <div className="dashboard-primary-header">
          <Link href="/code-arena/goals" className="stat-card-icon dashboard-primary-icon dashboard-primary-icon-link" aria-label="Open Routine">
            <img src="https://api.iconify.design/fluent-color/clock-24.svg" alt="" width={38} height={38} />
          </Link>
          <div className="dashboard-primary-heading">
            <div className="dashboard-primary-title-row">
              <h2 className="dashboard-primary-title">
                <Link href="/code-arena/goals" className="dashboard-primary-title-link">Routine</Link>
              </h2>
              <span className={`dashboard-routine-status dashboard-routine-status--${routineStatus.toLowerCase()}`}>
                {routineStatus}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              {displayedRoutine && (
                <button
                  type="button"
                  onClick={() => void handleToggleDoneOnDashboard(displayedRoutine, isDisplayedDone)}
                  title={isDisplayedDone ? 'Mark as incomplete' : 'Mark task as done'}
                  aria-label={isDisplayedDone ? `Unmark ${displayedRoutine.task_name}` : `Mark ${displayedRoutine.task_name} as done`}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isDisplayedDone ? '#22c55e' : 'var(--text-muted)',
                    flexShrink: 0,
                  }}
                >
                  {isDisplayedDone ? (
                    <CheckCircle2 size={17} />
                  ) : (
                    <span
                      style={{
                        width: 15,
                        height: 15,
                        borderRadius: '50%',
                        border: '2px solid var(--text-muted)',
                        display: 'inline-block',
                      }}
                    />
                  )}
                </button>
              )}
              <Link href="/code-arena/goals" style={{ textDecoration: 'none', minWidth: 0, flex: 1 }}>
                <p
                  className="dashboard-primary-name"
                  title={displayedRoutine?.task_name || undefined}
                  style={{
                    textDecoration: isDisplayedDone ? 'line-through' : 'none',
                    opacity: isDisplayedDone ? 0.65 : 1,
                  }}
                >
                  {displayedRoutine?.task_name || (routinesLoaded ? 'No routine scheduled' : 'Loading saved routine…')}
                </p>
              </Link>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {displayedRoutine ? (
            <div className="dashboard-routine-task-count">
              Task {taskIdx >= 0 ? taskIdx + 1 : sortedRoutines.length} of {sortedRoutines.length} · {todayCompletedCount}/{sortedRoutines.length} done today
            </div>
          ) : (
            <div className="dashboard-primary-detail">
              <span>{routinesLoaded ? 'No saved schedule' : 'Loading saved schedule'}</span>
              <p>{routinesLoaded ? 'Add a daily task to start your to-do & routine list.' : 'Checking your saved routine and scheduled times.'}</p>
            </div>
          )}

          {/* Daily Task Completion Analytics (Weekly 7D / Monthly 30D Bar Chart) */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.025)',
              border: '1px solid var(--border-default)',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-secondary)' }}>
              <BarChart3 size={13} style={{ color: '#22c55e' }} />
              {selectedBar ? (
                <>
                  {selectedBar.date.slice(5)}: <strong style={{ color: '#22c55e' }}>{selectedBar.count}</strong> done
                </>
              ) : (
                <>
                  {reportRange === '7d' ? 'Weekly' : 'Monthly'}: <strong style={{ color: 'var(--text-primary)' }}>{chartData.totalDone}</strong> done
                </>
              )}
            </span>
            <div style={{ display: 'inline-flex', gap: '4px' }}>
              <button
                type="button"
                onClick={() => { setReportRange('7d'); setSelectedBar(null); }}
                style={{
                  padding: '2px 7px',
                  borderRadius: '6px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: reportRange === '7d' ? '1px solid #22c55e' : '1px solid var(--border-default)',
                  background: reportRange === '7d' ? 'rgba(34, 197, 94, 0.14)' : 'transparent',
                  color: reportRange === '7d' ? '#22c55e' : 'var(--text-muted)',
                }}
              >
                7D
              </button>
              <button
                type="button"
                onClick={() => { setReportRange('30d'); setSelectedBar(null); }}
                style={{
                  padding: '2px 7px',
                  borderRadius: '6px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: reportRange === '30d' ? '1px solid #22c55e' : '1px solid var(--border-default)',
                  background: reportRange === '30d' ? 'rgba(34, 197, 94, 0.14)' : 'transparent',
                  color: reportRange === '30d' ? '#22c55e' : 'var(--text-muted)',
                }}
              >
                30D
              </button>
            </div>
          </div>

          <div
            aria-label={`${reportRange === '7d' ? '7-day' : '30-day'} completed tasks bar chart`}
            onMouseLeave={() => setSelectedBar(null)}
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: reportRange === '7d' ? '6px' : '2px',
              height: '44px',
              paddingTop: '4px',
            }}
          >
            {chartData.bars.length === 0 ? (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>No data</span>
            ) : (
              chartData.bars.map((pt, idx) => {
                const heightPct = pt.count > 0 ? Math.max(18, Math.round((pt.count / chartData.maxCount) * 100)) : 8;
                const isToday = idx === chartData.bars.length - 1;
                const isSelected = selectedBar?.date === pt.date;
                const shortLabel = pt.date.slice(5);
                return (
                  <button
                    key={pt.date}
                    type="button"
                    onMouseEnter={() => setSelectedBar(pt)}
                    onClick={() => setSelectedBar(curr => (curr?.date === pt.date ? null : pt))}
                    title={`${pt.date}: ${pt.count} task${pt.count === 1 ? '' : 's'} done`}
                    aria-label={`${pt.date}: ${pt.count} tasks done`}
                    style={{
                      flex: 1,
                      height: '100%',
                      padding: 0,
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      gap: '3px',
                      minWidth: 0,
                    }}
                  >
                    <div
                      style={{
                        width: '100%',
                        height: `${heightPct}%`,
                        borderRadius: '3px',
                        background:
                          isSelected
                            ? '#4ade80'
                            : pt.count > 0
                            ? isToday
                              ? '#22c55e'
                              : 'rgba(34, 197, 94, 0.55)'
                            : 'rgba(255, 255, 255, 0.08)',
                        transition: 'height 0.2s ease, background 0.15s ease',
                      }}
                    />
                    {reportRange === '7d' && (
                      <span style={{ fontSize: '9px', color: isToday || isSelected ? '#22c55e' : 'var(--text-muted)', lineHeight: 1 }}>
                        {isToday ? 'Today' : shortLabel}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
        </div>

        <div className="dashboard-primary-footer">
          <Link href="/code-arena/goals" style={{ color: 'inherit', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <span>{routines.length ? `${routines.length} scheduled tasks` : 'View Routine'}</span>
            <ArrowRight size={12} />
          </Link>
          <button
            type="button"
            className="dashboard-continue-btn dashboard-continue-btn--routine"
            onClick={handleOpenAddTask}
          >
            <Plus size={13} /> Task
          </button>
        </div>
      </Card>

      {isModalOpen && (
        <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add To-Do / Routine Task" size="md">
          <form onSubmit={handleAddTask} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                Task Title
              </label>
              <input
                autoFocus
                type="text"
                value={taskName}
                onChange={e => setTaskName(e.target.value)}
                placeholder="e.g. Solve 3 DSA problems"
                style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '14px', outline: 'none' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                Scheduled Time
              </label>
              <input
                type="time"
                value={timeSlot}
                onChange={e => setTimeSlot(e.target.value)}
                style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '14px', outline: 'none' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
              <Link href="/code-arena/goals" style={{ fontSize: '12px', color: 'var(--primary)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 650 }}>
                Open Full Routine →
              </Link>

              <div style={{ display: 'flex', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  style={{ padding: '10px 20px', borderRadius: '8px', background: 'var(--secondary)', color: 'var(--foreground)', border: '1px solid var(--border)', fontWeight: 'bold', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!taskName.trim() || isSaving}
                  style={{ padding: '10px 20px', borderRadius: '8px', background: 'var(--primary)', color: 'var(--primary-foreground)', border: 'none', fontWeight: 'bold', cursor: 'pointer', opacity: (!taskName.trim() || isSaving) ? 0.5 : 1 }}
                >
                  {isSaving ? 'Adding...' : 'Add Task'}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      <AlertComponent />
    </>
  );
}
