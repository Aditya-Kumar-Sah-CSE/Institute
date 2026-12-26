'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ArrowLeft, BarChart3, Clock, Edit3, Save, Plus, Trash2, SkipForward, CheckCircle2 } from 'lucide-react';
import Card from '@/components/ui/Card';
import { usePremiumAlert } from '../hooks/usePremiumAlert';
import {
  getActiveRoutineIndex,
  formatTime12h,
} from '../utils/routineSelection';

const DEFAULT_ROUTINE = [
  { time_slot: '04:00', task_name: 'Running / Exercise', sort_order: 0 },
  { time_slot: '06:00', task_name: 'Revision', sort_order: 1 },
  { time_slot: '08:00', task_name: 'Breakfast', sort_order: 2 },
  { time_slot: '10:00', task_name: 'Study Session 1', sort_order: 3 },
  { time_slot: '14:00', task_name: 'Lunch Break', sort_order: 4 },
  { time_slot: '16:00', task_name: 'Study Session 2', sort_order: 5 },
  { time_slot: '17:00', task_name: 'Play / Code', sort_order: 6 },
  { time_slot: '20:00', task_name: 'Dinner', sort_order: 7 },
  { time_slot: '22:00', task_name: 'Sleep', sort_order: 8 },
];

export default function GoalsClient() {
  const { alert: premiumAlert, AlertComponent } = usePremiumAlert();
  const [routines, setRoutines] = useState<any[]>([]);
  const [completions, setCompletions] = useState<any[]>([]);
  const [historyDays, setHistoryDays] = useState<{ date: string; count: number }[]>([]);
  const [reportRange, setReportRange] = useState<'7d' | '30d'>('7d');
  const [selectedBar, setSelectedBar] = useState<{ date: string; count: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Quick Add To-Do / Routine Task
  const [newTime, setNewTime] = useState('09:00');
  const [newTask, setNewTask] = useState('');
  const [addingTask, setAddingTask] = useState(false);

  // Bulk Routine editing
  const [editingRoutine, setEditingRoutine] = useState(false);
  const [draftRoutines, setDraftRoutines] = useState<any[]>([]);
  const [savingRoutine, setSavingRoutine] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [routinesRes, completionsRes, historyRes] = await Promise.all([
        fetch('/api/goals/routines'),
        fetch('/api/goals/routines/completions'),
        fetch('/api/goals/routines/completions?days=30'),
      ]);
      const [routinesData, completionsData, historyData] = await Promise.all([
        routinesRes.json(),
        completionsRes.json(),
        historyRes.json(),
      ]);
      if (routinesData.routines) setRoutines(routinesData.routines);
      if (completionsData.completions) setCompletions(completionsData.completions);
      if (Array.isArray(historyData.days)) setHistoryDays(historyData.days);
    } catch {
      setError('Failed to load routine data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const persistRoutines = async (nextList: any[]) => {
    const cleaned = nextList
      .filter(r => r.task_name?.trim())
      .sort((a, b) => a.time_slot.localeCompare(b.time_slot))
      .map((r, i) => ({ time_slot: r.time_slot, task_name: r.task_name.trim(), sort_order: i }));

    const res = await fetch('/api/goals/routines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routines: cleaned }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Failed to save routine.');
    }
    setRoutines(data.routines || cleaned);
    window.dispatchEvent(new CustomEvent('goal-update'));
  };

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTask.trim();
    if (!trimmed || addingTask) return;

    setAddingTask(true);
    try {
      await persistRoutines([
        ...routines,
        { time_slot: newTime || '09:00', task_name: trimmed },
      ]);
      setNewTask('');
    } catch (err: any) {
      premiumAlert(err?.message || 'Failed to add task.', 'Error', 'error');
    } finally {
      setAddingTask(false);
    }
  };

  const handleDeleteTask = async (indexToRemove: number) => {
    const prev = routines;
    const next = routines.filter((_, idx) => idx !== indexToRemove);
    setRoutines(next);
    try {
      await persistRoutines(next);
    } catch (err: any) {
      setRoutines(prev);
      premiumAlert(err?.message || 'Failed to delete task.', 'Delete Error', 'error');
    }
  };

  const handleToggleRoutineCompletion = async (slot: any, isCurrentlyDone: boolean) => {
    const slotId = slot.id || slot.time_slot;
    const prev = completions;
    const prevHistory = historyDays;
    const todayKey = new Date().toISOString().split('T')[0];
    if (isCurrentlyDone) {
      setCompletions(curr => curr.filter(c => c.task_id !== slotId));
    } else {
      setCompletions(curr => [
        ...curr.filter(c => c.task_id !== slotId),
        { task_id: slotId, task_name: slot.task_name, status: 'completed' },
      ]);
    }
    setHistoryDays(curr =>
      curr.map(pt =>
        pt.date === todayKey
          ? { ...pt, count: Math.max(0, pt.count + (isCurrentlyDone ? -1 : 1)) }
          : pt
      )
    );

    try {
      const res = await fetch('/api/goals/routines/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_id: slotId,
          task_name: slot.task_name,
          action: isCurrentlyDone ? 'delete' : 'create',
          status: 'completed',
        }),
      });
      if (res.ok) {
        window.dispatchEvent(new CustomEvent('goal-update'));
      } else {
        setCompletions(prev);
        setHistoryDays(prevHistory);
      }
    } catch {
      setCompletions(prev);
      setHistoryDays(prevHistory);
    }
  };

  const handleSkipRoutineTask = async (slot: any) => {
    const slotId = slot.id || slot.time_slot;
    const prev = completions;
    setCompletions(curr => [
      ...curr.filter(c => c.task_id !== slotId),
      { task_id: slotId, task_name: slot.task_name, status: 'skipped' },
    ]);

    try {
      const res = await fetch('/api/goals/routines/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_id: slotId,
          task_name: slot.task_name,
          action: 'create',
          status: 'skipped',
        }),
      });
      if (res.ok) {
        window.dispatchEvent(new CustomEvent('goal-update'));
      } else {
        setCompletions(prev);
      }
    } catch {
      setCompletions(prev);
    }
  };

  const handleStartEditRoutine = () => {
    setEditingRoutine(true);
    setDraftRoutines(routines.length > 0 ? routines.map(r => ({ ...r })) : DEFAULT_ROUTINE.map(r => ({ ...r })));
  };

  const handleLoadDefaults = () => {
    setDraftRoutines(DEFAULT_ROUTINE.map(r => ({ ...r })));
  };

  const handleAddSlot = () => {
    setDraftRoutines(prev => [...prev, { time_slot: '12:00', task_name: '', sort_order: prev.length }]);
  };

  const handleRemoveSlot = (idx: number) => {
    setDraftRoutines(prev => prev.filter((_, i) => i !== idx).map((r, i) => ({ ...r, sort_order: i })));
  };

  const handleSaveRoutine = async () => {
    setSavingRoutine(true);
    try {
      await persistRoutines(draftRoutines);
      setEditingRoutine(false);
    } catch {
      premiumAlert('Failed to save routine.', 'Save Error', 'error');
    } finally {
      setSavingRoutine(false);
    }
  };

  const activeSlotIdx = getActiveRoutineIndex(routines);
  const completedCount = routines.filter(slot => {
    const slotId = slot.id || slot.time_slot;
    return completions.some(c => c.task_id === slotId && c.status === 'completed');
  }).length;

  const analytics = useMemo(() => {
    const last7 = historyDays.slice(-7);
    const weeklyTotal = last7.reduce((s, d) => s + d.count, 0);
    const monthlyTotal = historyDays.reduce((s, d) => s + d.count, 0);
    const bestDay = historyDays.reduce((best, d) => (d.count > best.count ? d : best), { date: '', count: 0 });
    let streak = 0;
    for (let i = historyDays.length - 1; i >= 0; i--) {
      if (historyDays[i].count > 0) streak++;
      else break;
    }
    const bars = reportRange === '7d' ? last7 : historyDays;
    const maxCount = Math.max(1, ...bars.map(b => b.count));
    const avgPerDay = bars.length ? (bars.reduce((s, b) => s + b.count, 0) / bars.length).toFixed(1) : '0.0';
    return { weeklyTotal, monthlyTotal, bestDay, streak, bars, maxCount, avgPerDay };
  }, [historyDays, reportRange]);

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
        Loading your daily routine...
      </div>
    );
  }

  return (
    <div className="goals-page-container">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', width: '100%' }}>
          <Link href="/dashboard" style={{ display: 'grid', placeItems: 'center', width: '38px', height: '38px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)', color: 'var(--text-muted)', textDecoration: 'none', flexShrink: 0 }} title="Back to Dashboard">
            <ArrowLeft size={18} />
          </Link>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 800 }} className="text-gradient">My Daily Routine &amp; To-Do</h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
              {routines.length ? `${completedCount}/${routines.length} tasks done today` : 'Add tasks and manage your daily schedule'}
            </p>
          </div>
        </div>
      </header>

      {error && (
        <div style={{ padding: '16px', background: 'rgba(239,68,68,0.1)', border: '1px solid var(--neon-red)', borderRadius: '8px', color: '#ff8888', marginBottom: '24px' }}>
          {error}
        </div>
      )}

      <div style={{ maxWidth: '900px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* ── DETAILED TASK COMPLETION ANALYTICS ── */}
        <Card variant="glass" padding="lg">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <BarChart3 size={18} style={{ color: '#22c55e' }} />
              Task Completion Analytics
            </h2>
            <div style={{ display: 'inline-flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setReportRange('7d')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: reportRange === '7d' ? '1px solid #22c55e' : '1px solid var(--glass-border)',
                  background: reportRange === '7d' ? 'rgba(34,197,94,0.14)' : 'transparent',
                  color: reportRange === '7d' ? '#22c55e' : 'var(--text-muted)',
                }}
              >
                Weekly (7D)
              </button>
              <button
                type="button"
                onClick={() => setReportRange('30d')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: reportRange === '30d' ? '1px solid #22c55e' : '1px solid var(--glass-border)',
                  background: reportRange === '30d' ? 'rgba(34,197,94,0.14)' : 'transparent',
                  color: reportRange === '30d' ? '#22c55e' : 'var(--text-muted)',
                }}
              >
                Monthly (30D)
              </button>
            </div>
          </div>

          <div className="goals-analytics-grid">
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Today</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#22c55e' }}>
                {completedCount}/{routines.length}
              </div>
            </div>
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Weekly (7D)</div>
              <div style={{ fontSize: '20px', fontWeight: 800 }}>{analytics.weeklyTotal}</div>
            </div>
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Monthly (30D)</div>
              <div style={{ fontSize: '20px', fontWeight: 800 }}>{analytics.monthlyTotal}</div>
            </div>
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--glass-border)' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Avg / Day · Streak</div>
              <div style={{ fontSize: '18px', fontWeight: 800 }}>
                {analytics.avgPerDay} · <span style={{ color: '#22c55e' }}>{analytics.streak}d</span>
              </div>
            </div>
          </div>

          <div
            aria-label={`${reportRange === '7d' ? 'Weekly' : 'Monthly'} task completion bar chart`}
            onMouseLeave={() => setSelectedBar(null)}
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: reportRange === '7d' ? '10px' : '4px',
              height: '130px',
              padding: '10px 8px 4px',
              borderRadius: '10px',
              background: 'rgba(255,255,255,0.02)',
              border: '1px solid var(--glass-border)',
            }}
          >
            {analytics.bars.length === 0 ? (
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 'auto' }}>No completion data yet</span>
            ) : (
              analytics.bars.map((pt, idx) => {
                const isToday = idx === analytics.bars.length - 1;
                const isSelected = selectedBar?.date === pt.date;
                const heightPct = pt.count > 0 ? Math.max(12, Math.round((pt.count / analytics.maxCount) * 100)) : 5;
                return (
                  <button
                    key={pt.date}
                    type="button"
                    onMouseEnter={() => setSelectedBar(pt)}
                    onClick={() => setSelectedBar(curr => (curr?.date === pt.date ? null : pt))}
                    title={`${pt.date}: ${pt.count} task${pt.count === 1 ? '' : 's'} completed`}
                    aria-label={`${pt.date}: ${pt.count} tasks completed`}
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
                      gap: '4px',
                      minWidth: 0,
                    }}
                  >
                    {reportRange === '7d' && (
                      <span style={{ fontSize: '10px', fontWeight: 700, color: pt.count > 0 || isSelected ? 'var(--text-main)' : 'var(--text-muted)' }}>
                        {pt.count}
                      </span>
                    )}
                    <div
                      style={{
                        width: '100%',
                        height: `${heightPct}%`,
                        borderRadius: '4px',
                        background:
                          isSelected
                            ? '#4ade80'
                            : pt.count > 0
                            ? isToday
                              ? '#22c55e'
                              : 'rgba(34,197,94,0.55)'
                            : 'rgba(255,255,255,0.08)',
                        transition: 'height 0.2s ease, background 0.15s ease',
                      }}
                    />
                    {(reportRange === '7d' || idx % 5 === 0 || isToday) && (
                      <span style={{ fontSize: '9.5px', color: isToday || isSelected ? '#22c55e' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {isToday ? 'Today' : pt.date.slice(5)}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
          <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
            <span>
              {selectedBar ? (
                <>Selected: <strong style={{ color: '#22c55e' }}>{selectedBar.date}</strong> ({selectedBar.count} tasks)</>
              ) : (
                <>Tap or hover any bar for daily breakdown</>
              )}
            </span>
            {analytics.bestDay.count > 0 && (
              <span>
                Best day (30D): <strong style={{ color: 'var(--text-main)' }}>{analytics.bestDay.date}</strong> ({analytics.bestDay.count} tasks)
              </span>
            )}
          </div>
        </Card>

        <Card variant="glass" padding="lg" style={{ overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={18} style={{ color: 'var(--neon-cyan)' }} />
              Daily Routine
            </h2>
            {!editingRoutine ? (
              <button onClick={handleStartEditRoutine} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 12px', borderRadius: '6px', background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.35)', color: '#22c55e', cursor: 'pointer', fontSize: '12px', fontWeight: 700 }}>
                <Edit3 size={12} /> Edit Routine
              </button>
            ) : (
              <div style={{ display: 'flex', gap: '6px' }}>
                <button onClick={handleLoadDefaults} style={{ padding: '6px 10px', borderRadius: '6px', background: 'rgba(255,255,255,0.05)', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '11px', fontWeight: 700 }}>
                  Load Defaults
                </button>
                <button onClick={() => setEditingRoutine(false)} style={{ padding: '6px 10px', borderRadius: '6px', background: 'rgba(255,255,255,0.05)', border: '1px solid var(--glass-border)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '11px', fontWeight: 700 }}>
                  Cancel
                </button>
                <button onClick={handleSaveRoutine} disabled={savingRoutine} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 12px', borderRadius: '6px', background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', cursor: 'pointer', fontSize: '11px', fontWeight: 700, opacity: savingRoutine ? 0.5 : 1 }}>
                  <Save size={12} /> {savingRoutine ? 'Saving...' : 'Save'}
                </button>
              </div>
            )}
          </div>

          {!editingRoutine && (
            <form onSubmit={handleQuickAddTask} style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
              <input
                type="time"
                value={newTime}
                onChange={e => setNewTime(e.target.value)}
                aria-label="Scheduled time"
                style={{ width: '120px', padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '13px', outline: 'none' }}
              />
              <input
                type="text"
                value={newTask}
                onChange={e => setNewTask(e.target.value)}
                placeholder="Add a new task (e.g. Solve 2 LeetCode mediums)..."
                aria-label="Task title"
                style={{ flex: 1, minWidth: '180px', padding: '8px 12px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '13px', outline: 'none' }}
              />
              <button
                type="submit"
                disabled={!newTask.trim() || addingTask}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '8px 14px', borderRadius: '8px', background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', fontWeight: 700, fontSize: '12.5px', cursor: 'pointer', opacity: (!newTask.trim() || addingTask) ? 0.55 : 1 }}
              >
                <Plus size={14} /> {addingTask ? 'Adding...' : 'Task'}
              </button>
            </form>
          )}

          {editingRoutine ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="daily-routine-edit-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 110px) minmax(0, 1fr) 32px', gap: '8px', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', padding: '0 4px' }}>
                <span>Time</span><span>Task</span><span></span>
              </div>
              {draftRoutines.map((slot, i) => (
                <div key={i} className="daily-routine-edit-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 110px) minmax(0, 1fr) 32px', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="time"
                    value={slot.time_slot}
                    onChange={e => {
                      const updated = [...draftRoutines];
                      updated[i] = { ...updated[i], time_slot: e.target.value };
                      setDraftRoutines(updated);
                    }}
                    style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '8px', borderRadius: '6px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '13px', outline: 'none' }}
                  />
                  <input
                    type="text"
                    value={slot.task_name}
                    onChange={e => {
                      const updated = [...draftRoutines];
                      updated[i] = { ...updated[i], task_name: e.target.value };
                      setDraftRoutines(updated);
                    }}
                    placeholder="Task name..."
                    style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '8px', borderRadius: '6px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '13px', outline: 'none' }}
                  />
                  <button type="button" onClick={() => handleRemoveSlot(i)} title="Delete task" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: '6px', padding: '6px', cursor: 'pointer', color: '#ef4444', display: 'grid', placeItems: 'center' }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <button type="button" onClick={handleAddSlot} style={{ display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'center', padding: '8px', borderRadius: '6px', background: 'rgba(255,255,255,0.03)', border: '1px dashed var(--glass-border)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>
                <Plus size={14} /> Add Time Slot
              </button>
            </div>
          ) : (
            routines.length === 0 ? (
              <div style={{ padding: '32px 0', textAlign: 'center' }}>
                <Clock size={34} style={{ color: 'var(--text-muted)', marginBottom: '10px' }} />
                <p style={{ color: 'var(--text-secondary)', fontSize: '13px', margin: 0 }}>No tasks yet. Add one above or load defaults.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {routines.map((slot, i) => {
                  const isActive = i === activeSlotIdx;
                  const isPast = i < activeSlotIdx;
                  const slotId = slot.id || slot.time_slot;

                  const compTask = completions.find(c => c.task_id === slotId);
                  const isCompleted = compTask?.status === 'completed';
                  const isSkipped = compTask?.status === 'skipped';
                  const isDone = isCompleted || isSkipped;

                  return (
                    <div
                      key={slot.id || `${slot.time_slot}-${i}`}
                      className="daily-routine-item-row"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '36px 88px minmax(0, 1fr) auto',
                        gap: '10px',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: '8px',
                        background: isActive ? 'rgba(34,197,94,0.08)' : 'transparent',
                        borderLeft: isActive ? '3px solid #22c55e' : '3px solid transparent',
                        opacity: isDone ? 0.55 : isPast ? 0.78 : 1,
                        transition: 'opacity 0.15s ease, background-color 0.15s ease',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleRoutineCompletion(slot, isCompleted)}
                        title={isCompleted ? 'Mark as Incomplete' : 'Mark as Completed'}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          display: 'grid',
                          placeItems: 'center',
                          color: isCompleted ? '#22c55e' : 'var(--text-muted)',
                        }}
                      >
                        {isCompleted ? <CheckCircle2 size={16} /> : <div style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid var(--text-muted)' }} />}
                      </button>

                      <div style={{ fontSize: '13px', fontWeight: isActive ? 800 : 500, color: isActive ? 'var(--text-main)' : 'var(--text-secondary)' }}>
                        {formatTime12h(slot.time_slot)}
                      </div>

                      <div style={{ fontSize: '13px', color: isActive ? '#22c55e' : 'var(--text-main)', textDecoration: isCompleted ? 'line-through' : 'none', minWidth: 0, overflowWrap: 'anywhere' }}>
                        {slot.task_name}
                      </div>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        {!isDone && (
                          <button
                            type="button"
                            onClick={() => handleSkipRoutineTask(slot)}
                            title="Skip Task"
                            style={{
                              background: 'rgba(255,255,255,0.03)',
                              border: '1px solid var(--glass-border)',
                              borderRadius: '6px',
                              padding: '5px 8px',
                              cursor: 'pointer',
                              color: 'var(--text-muted)',
                              display: 'grid',
                              placeItems: 'center',
                            }}
                          >
                            <SkipForward size={13} style={{ color: 'var(--text-secondary)' }} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteTask(i)}
                          title={`Delete ${slot.task_name}`}
                          aria-label={`Delete ${slot.task_name}`}
                          style={{
                            background: 'rgba(239,68,68,0.08)',
                            border: '1px solid rgba(239,68,68,0.22)',
                            borderRadius: '6px',
                            padding: '5px 8px',
                            cursor: 'pointer',
                            color: '#ef4444',
                            display: 'grid',
                            placeItems: 'center',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </Card>
      </div>

      <AlertComponent />
    </div>
  );
}
