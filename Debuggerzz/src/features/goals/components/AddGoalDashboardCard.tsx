'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import Card from '@/components/ui/Card';
import { ArrowRight, Play } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

const FocusModeWindow = dynamic(() => import('./FocusModeWindow'), { ssr: false });
const Modal = dynamic(() => import('@/components/ui/Modal'), { ssr: false });
import { usePremiumAlert } from '../hooks/usePremiumAlert';
import {
  getActiveRoutine,
  getDueRoutineTask,
  sortRoutinesByTime,
  formatTime12h,
  formatMinsToHm,
  timeSlotToMinutes,
  type RoutineSlot,
  type CompletionRecord,
} from '../utils/routineSelection';
import { fetchDeduplicated } from '../utils/fetchDeduplicated';

export default function AddGoalDashboardCard({
  initialGoal,
  initialActiveSession,
  initialRoutines,
  initialCompletions,
}: {
  initialGoal: any;
  initialActiveSession?: any;
  initialRoutines?: any[];
  initialCompletions?: any[];
}) {
  const { alert: premiumAlert, AlertComponent } = usePremiumAlert();
  const router = useRouter();
  const [goal, setGoal] = useState<any>(initialGoal);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeSession, setActiveSession] = useState<any>(initialActiveSession ?? null);

  // Form State
  const [goalText, setGoalText] = useState('');
  const [durationMins, setDurationMins] = useState(30);
  const [durationInput, setDurationInput] = useState('30');
  const [routine, setRoutine] = useState(false);
  const [reminder, setReminder] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [autoStartFocus, setAutoStartFocus] = useState(false);
  const [timeLeftStr, setTimeLeftStr] = useState('');
  const [routines, setRoutines] = useState<any[]>(initialRoutines ?? []);
  const [completions, setCompletions] = useState<any[]>(initialCompletions ?? []);
  const [routineClock, setRoutineClock] = useState<Date | null>(null);
  const [routinesLoaded, setRoutinesLoaded] = useState(initialRoutines !== undefined);

  // Sync / Prefill form fields when modal opens or goal updates
  useEffect(() => {
    if (goal) {
      setGoalText(goal.goal_text || '');
      setDurationMins(goal.duration_mins || 30);
      setDurationInput((goal.duration_mins || 30).toString());
      setRoutine(goal.routine || false);
      if (goal.reminder_time) {
        setReminder(goal.reminder_time.slice(0, 5));
      } else {
        setReminder('');
      }
    }
  }, [goal, isModalOpen]);

  const validateActiveSession = (sess: any): any | null => {
    if (!sess) return null;
    if (typeof window !== 'undefined' && sessionStorage.getItem('dismissed_focus_session_' + sess.id)) {
      return null;
    }
    const totalSecs = (sess.duration_mins || 30) * 60;
    const startedMs = sess.started_at ? new Date(sess.started_at).getTime() : Date.now();
    let cumPauseSecs = Number(sess.cumulative_pause_seconds || 0);

    if (sess.is_paused && sess.last_paused_at) {
      const lastPausedMs = new Date(sess.last_paused_at).getTime();
      cumPauseSecs += Math.max(0, Math.floor((Date.now() - lastPausedMs) / 1000));
    }

    const elapsedSecs = sess.is_paused
      ? cumPauseSecs
      : Math.max(0, Math.floor((Date.now() - startedMs) / 1000) - cumPauseSecs);

    const remaining = Math.max(0, totalSecs - elapsedSecs);

    if (remaining <= 0) {
      fetch('/api/goals/sessions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sess.id,
          progress_mins: sess.duration_mins,
          status: 'completed',
        }),
      }).catch(() => {});
      return null;
    }

    return sess;
  };

  useEffect(() => {
    const controller = new AbortController();
    const hasHydratedGoalData =
      initialActiveSession !== undefined &&
      initialRoutines !== undefined &&
      initialCompletions !== undefined;

    if (initialActiveSession !== undefined) {
      setActiveSession(validateActiveSession(initialActiveSession));
    }

    if (hasHydratedGoalData) {
      return () => controller.abort();
    }

    if (initialActiveSession === undefined) {
      fetchDeduplicated('/api/goals/sessions?active=true', 5000, { signal: controller.signal })
        .then(data => {
          if (data.sessions && data.sessions.length > 0) {
            setActiveSession(validateActiveSession(data.sessions[0]));
          } else {
            setActiveSession(null);
          }
        })
        .catch(() => {});
    }

    if (initialRoutines === undefined) {
      fetchDeduplicated('/api/goals/routines', 5000, { signal: controller.signal })
        .then(data => {
          if (data.routines) {
            setRoutines(data.routines);
          }
        })
        .catch(() => {})
        .finally(() => setRoutinesLoaded(true));
    }

    if (initialCompletions === undefined) {
      fetchDeduplicated('/api/goals/routines/completions', 5000, { signal: controller.signal })
        .then(data => {
          if (data.completions) {
            setCompletions(data.completions);
          }
        })
        .catch(() => {});
    }

    return () => controller.abort();
  }, [initialActiveSession, initialRoutines, initialCompletions]);

  // Listen for custom event to open modal from outside (like PinnedGoalAlert)
  useEffect(() => {
    const handleOpenModal = () => setIsModalOpen(true);
    window.addEventListener('open-goal-modal', handleOpenModal);
    return () => window.removeEventListener('open-goal-modal', handleOpenModal);
  }, []);

  // Sync state dynamically on goal-update event
  useEffect(() => {
    const handleUpdate = () => {
      fetchDeduplicated('/api/goals/sessions?active=true', 0)
        .then(data => {
           if (data.sessions && data.sessions.length > 0) {
              setActiveSession(validateActiveSession(data.sessions[0]));
           } else {
              setActiveSession(null);
           }
        })
        .catch(() => {});

      fetchDeduplicated('/api/goals/routines/completions', 0)
        .then(data => {
           if (data.completions) {
             setCompletions(data.completions);
           }
        })
        .catch(() => {});
    };

    window.addEventListener('goal-update', handleUpdate);
    return () => window.removeEventListener('goal-update', handleUpdate);
  }, []);

  // Update countdown timer inline on dashboard card
  useEffect(() => {
    if (!activeSession) {
      setTimeLeftStr('');
      return;
    }
    const totalSeconds = activeSession.duration_mins * 60;
    
    const updateCountdown = () => {
      let currentProgress = activeSession.progress_mins * 60;
      try {
        const cached = localStorage.getItem('focus_session_progress_' + activeSession.id);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed.status === 'running') {
            const elapsed = Math.floor((Date.now() - parsed.lastUpdated) / 1000);
            currentProgress = Math.min(parsed.progress + elapsed, totalSeconds);
          } else {
            currentProgress = parsed.progress;
          }
        }
      } catch {}
      
      const remaining = Math.max(0, totalSeconds - currentProgress);
      const mins = Math.floor(remaining / 60).toString().padStart(2, '0');
      const secs = (remaining % 60).toString().padStart(2, '0');
      setTimeLeftStr(`${mins}:${secs}`);
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [activeSession]);

  useEffect(() => {
    const updateClock = () => setRoutineClock(new Date());
    updateClock();
    const interval = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const handleSaveGoal = async () => {
    let finalMins = parseInt(durationInput) || durationMins || 30;
    if (finalMins < 5) finalMins = 5;
    if (finalMins > 480) finalMins = 480;

    setIsSaving(true);
    try {
      const res = await fetch('/api/goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal_text: goalText,
          duration_mins: finalMins,
          routine,
          reminder_time: reminder || null
        })
      });
      const data = await res.json();
      if (res.ok) {
         setGoal(data.goal);
         setIsModalOpen(false);
         if (autoStartFocus) {
            handleStartFocus(data.goal);
         } else {
            router.refresh();
            window.dispatchEvent(new CustomEvent('goal-update'));
         }
      }
    } catch {
      premiumAlert('Failed to save new goal configuration.', 'Error', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartFocus = async (targetGoal: any) => {
    try {
      const res = await fetch('/api/goals/sessions', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ goal_id: targetGoal.id, duration_mins: targetGoal.duration_mins })
      });
      const data = await res.json();
      if (res.ok) {
         setActiveSession({ ...data.session, student_goals: { goal_text: targetGoal.goal_text }});
         window.dispatchEvent(new CustomEvent('goal-update'));
      } else {
         window.dispatchEvent(new CustomEvent('goal-update'));
      }
    } catch {}
  };

  const handleStartRoutineFocus = async (task: any) => {
    try {
      const res = await fetch('/api/goals/sessions', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({
           goal_id: goal?.id || null,
           task_id: task.id || task.time_slot,
           task_name: task.task_name,
           duration_mins: Number(task.duration_mins) || 30
         })
      });
      const data = await res.json();
      if (res.ok) {
         setActiveSession({
           ...data.session,
           task_name: task.task_name,
           student_goals: goal ? { goal_text: goal.goal_text } : null
         });
         window.dispatchEvent(new CustomEvent('goal-update'));
      } else {
         window.dispatchEvent(new CustomEvent('goal-update'));
      }
    } catch {}
  };

  const handleDurationChange = (val: string) => {
     setDurationInput(val);
     const parsed = parseInt(val);
     if (!isNaN(parsed) && parsed >= 5 && parsed <= 480) {
        setDurationMins(parsed);
     }
  };

  const handleDurationBlur = () => {
     let val = parseInt(durationInput) || 30;
     if (val < 5) val = 5;
     if (val > 480) val = 480;
     setDurationMins(val);
     setDurationInput(val.toString());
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

  return (
    <>
      <Card variant="glass" padding="lg" className="stat-card dashboard-primary-card dashboard-routine-card">
        <div className="dashboard-primary-header">
          <div className="stat-card-icon dashboard-primary-icon">
            <img src="https://api.iconify.design/fluent-color/clock-24.svg" alt="" width={38} height={38} />
          </div>
          <div className="dashboard-primary-heading">
            <div className="dashboard-primary-title-row">
              <h2 className="dashboard-primary-title"> Routine</h2>
              <span className={`dashboard-routine-status dashboard-routine-status--${(activeSession ? 'Ongoing' : routineStatus).toLowerCase()}`}>
                {activeSession ? 'Ongoing' : routineStatus}
              </span>
            </div>
            <p className="dashboard-primary-name" title={activeSession?.task_name || displayedRoutine?.task_name || undefined}>
              {activeSession ? activeSession.task_name || 'Focus session' : displayedRoutine?.task_name || (routinesLoaded ? 'No routine scheduled' : 'Loading saved routine…')}
            </p>
          </div>
        </div>

        {activeSession ? (
          <div className="dashboard-primary-detail">
            <span>Active focus session</span>
            <p>{timeLeftStr || '00:00'} remaining</p>
          </div>
        ) : displayedRoutine ? (
          <>
            <div className="dashboard-routine-task-count">Task {taskIdx >= 0 ? taskIdx + 1 : sortedRoutines.length} of {sortedRoutines.length}</div>
            <div className="dashboard-routine-times">
              <div><span>Start</span><strong>{formatTime12h(displayedRoutine.time_slot)}</strong></div>
              <div><span>End</span><strong>{formatTime12h(nextRoutine?.time_slot || displayedRoutine.time_slot)}</strong></div>
              <div><span>Duration</span><strong>{formatMinsToHm(routineDurationMins || 1440)}</strong></div>
            </div>
            <div className="dashboard-primary-detail">
              <span>{routineStatus === 'Completed' ? "Today's routine" : ''}</span>
              <p>{routineStatus === 'Completed' ? 'All scheduled tasks are complete for today.' : ''}</p>
            </div>
          </>
        ) : (
          <div className="dashboard-primary-detail">
            <span>{routinesLoaded ? 'No saved schedule' : 'Loading saved schedule'}</span>
            <p>{routinesLoaded ? 'Create a daily routine to see its next task and time window here.' : 'Checking your saved routine and scheduled times.'}</p>
          </div>
        )}

        <div className="dashboard-primary-footer">
          <span>{routines.length ? `${routines.length} scheduled tasks` : 'Build a daily schedule'}</span>
          {activeSession ? (
            <Link href="/code-arena/goals" className="dashboard-continue-btn dashboard-continue-btn--routine">Resume Focus <Play size={13} fill="currentColor" /></Link>
          ) : dueTask && routineStatus !== 'Upcoming' ? (
            <button type="button" className="dashboard-continue-btn dashboard-continue-btn--routine" onClick={() => void handleStartRoutineFocus({ ...dueTask, duration_mins: routineDurationMins })}>Start Task <Play size={13} fill="currentColor" /></button>
          ) : (
            <Link href="/code-arena/goals" className="dashboard-continue-btn dashboard-continue-btn--routine">{routines.length ? 'View Routine' : 'Set Routine'} <ArrowRight size={13} /></Link>
          )}
        </div>
      </Card>

      {isModalOpen && (
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Create Learning Goal" size="md">
         <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
               <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: 'var(--text-secondary)', marginBottom: '8px' }}>Goal (E.g. Complete DSA Sheet)</label>
               <input 
                 autoFocus
                 type="text" 
                 value={goalText} onChange={e => setGoalText(e.target.value)} 
                 placeholder="What do you want to achieve?"
                 style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '14px', outline: 'none' }}
               />
            </div>

            <div style={{ display: 'flex', gap: '16px' }}>
               <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: 'var(--text-secondary)', marginBottom: '8px' }}>Duration (mins/day)</label>
                  <input
                     type="number"
                     min={5}
                     max={480}
                     value={durationInput}
                     onChange={e => handleDurationChange(e.target.value)}
                     onBlur={handleDurationBlur}
                     style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '14px', outline: 'none' }}
                  />
                  <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                     {[15, 25, 30, 45, 60, 90, 120, 240, 480].map(v => (
                        <button
                           key={v}
                           type="button"
                           onClick={() => {
                              setDurationMins(v);
                              setDurationInput(v.toString());
                           }}
                           style={{
                              padding: '4px 10px',
                              borderRadius: '12px',
                              border: durationMins === v ? '1px solid var(--primary)' : '1px solid var(--border)',
                              background: durationMins === v ? 'var(--subtle-green)' : 'transparent',
                              color: durationMins === v ? 'var(--primary)' : 'var(--muted-foreground)',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              transition: 'all 0.15s',
                           }}
                        >
                           {v >= 60 ? `${v/60}h` : `${v}m`}
                        </button>
                     ))}
                  </div>
               </div>
               <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', color: 'var(--text-secondary)', marginBottom: '8px' }}>Reminder Time (Optional)</label>
                  <input 
                    type="time" 
                    value={reminder} onChange={e => setReminder(e.target.value)} 
                    style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '14px', outline: 'none' }}
                  />
               </div>
            </div>

            <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
               <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' }}>
                  <input type="checkbox" checked={routine} onChange={e => setRoutine(e.target.checked)} style={{ transform: 'scale(1.2)' }} />
                  Set as Daily Routine
               </label>
               
               <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' }}>
                  <input type="checkbox" checked={autoStartFocus} onChange={e => setAutoStartFocus(e.target.checked)} style={{ transform: 'scale(1.2)' }} />
                  Start Focus Mode Now
               </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
               <Link href="/code-arena/goals" style={{ fontSize: '12px', color: 'var(--primary)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 650 }}>
                  🕐 View All Goals →
               </Link>
               
               <div style={{ display: 'flex', gap: '12px' }}>
                  <button onClick={() => setIsModalOpen(false)} style={{ padding: '10px 20px', borderRadius: '8px', background: 'var(--secondary)', color: 'var(--foreground)', border: '1px solid var(--border)', fontWeight: 'bold', cursor: 'pointer' }}>Cancel</button>
                  <button onClick={handleSaveGoal} disabled={!goalText || isSaving} style={{ padding: '10px 20px', borderRadius: '8px', background: 'var(--primary)', color: 'var(--primary-foreground)', border: 'none', fontWeight: 'bold', cursor: 'pointer', opacity: (!goalText || isSaving) ? 0.5 : 1 }}>
                     {isSaving ? 'Saving...' : 'Set Goal'}
                  </button>
               </div>
            </div>
            

         </div>
      </Modal>
      )}

      {activeSession && (
         <FocusModeWindow 
            activeSession={activeSession}
            onComplete={() => {
              if (activeSession?.id && typeof window !== 'undefined') {
                sessionStorage.setItem('dismissed_focus_session_' + activeSession.id, 'true');
              }
              setActiveSession(null);
            }}
            onExit={() => { 
              if (activeSession?.id && typeof window !== 'undefined') {
                sessionStorage.setItem('dismissed_focus_session_' + activeSession.id, 'true');
              }
              setActiveSession(null); 
              router.refresh(); 
            }}
         />
      )}
       <AlertComponent />
    </>
  );
}
