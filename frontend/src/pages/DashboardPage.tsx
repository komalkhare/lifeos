import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlarmClock,
  ArrowUpRight,
  Bell,
  BookOpen,
  Briefcase,
  CalendarClock,
  Check,
  Droplets,
  Flame,
  FolderKanban,
  IndianRupee,
  Mic,
  MicOff,
  Moon,
  Play,
  Plus,
  Sparkles,
  Sun,
  TrendingUp,
  Utensils,
  Wand2,
} from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AiChatWidget } from '../components/AiChatWidget';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { previewNaturalCommand } from '../lib/nlpPreview';
import { formatLocalDateTime, formatLocalTime, getGreeting, isOverdue, isSameLocalDay } from '../lib/time';
import { getSpeechCapability, startVoiceRecognition } from '../lib/voice';
import type { AiChatResponse } from '../types';

interface WeeklyData {
  days: Array<{ date: string; day: string; completed: number; scheduled: number; habits_completed: number }>;
  total_completed_week: number;
}

interface DailyPlan {
  next_recommended?: { task_id: string; title: string; priority: string; due_local: string; reason: string } | null;
  conflicts: Array<{ task_a_title: string; task_b_title: string; overlap_minutes: number }>;
  available_slots: Array<{ start_local: string; end_local: string; duration_minutes: number }>;
  proposed_reschedules: Array<{
    task_id: string;
    title: string;
    proposed_start_utc: string;
    proposed_due_utc: string;
    proposed_window_local: string;
    is_protected_deadline: boolean;
  }>;
}

interface ReminderRow {
  id: string;
  task_id: string;
  task_title: string;
  scheduled_at: string;
  reminder_type: string;
}

interface SideBusinessPulse {
  month_net_inr: number;
  monthly_target_max_inr: number;
  pipeline_count: number;
  pipeline_value_inr: number;
}

interface DailyBriefData {
  report_type: 'morning' | 'evening';
  summary_text: string;
  suggestions_for_tomorrow?: string[];
}

type QueueTab = 'today' | 'overdue' | 'pending' | 'completed';

const formatInr = (value: number): string =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value || 0);

export const DashboardPage: React.FC = () => {
  const {
    tasks,
    habits,
    projects,
    jobs,
    preferences,
    setQuickAddOpen,
    setActiveNav,
    setSelectedTask,
    completeTask,
    snoozeTask,
    refreshAll,
    refreshTasks,
    refreshHabits,
    startFocus,
    pushToast,
  } = useApp();

  const tz = preferences?.timezone || 'Asia/Kolkata';
  const isDark = preferences?.theme === 'dark';
  const [weekly, setWeekly] = useState<WeeklyData | null>(null);
  const [plan, setPlan] = useState<DailyPlan | null>(null);
  const [reminders, setReminders] = useState<ReminderRow[]>([]);
  const [sidePulse, setSidePulse] = useState<SideBusinessPulse | null>(null);
  const [briefMode, setBriefMode] = useState<'morning' | 'evening'>(() => {
    const hr = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()));
    return hr >= 17 ? 'evening' : 'morning';
  });
  const [brief, setBrief] = useState<DailyBriefData | null>(null);
  const [queueTab, setQueueTab] = useState<QueueTab>('today');
  const [nlCapture, setNlCapture] = useState('');
  const [nlBusy, setNlBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const [clockText, setClockText] = useState('');
  const [dateText, setDateText] = useState('');

  useEffect(() => {
    const tick = () => {
      const nowTick = new Date();
      setClockText(
        new Intl.DateTimeFormat('en-IN', {
          timeZone: tz,
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        }).format(nowTick)
      );
      setDateText(
        new Intl.DateTimeFormat('en-IN', {
          timeZone: tz,
          weekday: 'long',
          day: 'numeric',
          month: 'short',
        }).format(nowTick)
      );
    };
    tick();
    const id = window.setInterval(tick, 15000);
    return () => window.clearInterval(id);
  }, [tz]);

  useEffect(() => {
    api.get<WeeklyData>('/reports/weekly').then(setWeekly).catch(() => {});
    api.get<DailyPlan>('/planner/daily').then(setPlan).catch(() => {});
    api.get<ReminderRow[]>('/reminders?status_filter=pending').then(setReminders).catch(() => {});
    api.get<SideBusinessPulse>('/side-business/summary').then(setSidePulse).catch(() => {});
  }, [tasks]);

  useEffect(() => {
    api.get<DailyBriefData>(`/reports/${briefMode}`).then(setBrief).catch(() => {});
  }, [briefMode, tasks, habits]);

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
    };
  }, []);

  const now = new Date();
  const todayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== 'cancelled' && isSameLocalDay(t.due_at, now, tz))
        .sort((a, b) => (a.due_at || '').localeCompare(b.due_at || '')),
    [tasks, tz]
  );

  const pendingTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'pending' || t.status === 'in_progress')
        .sort((a, b) => (a.due_at || '9999').localeCompare(b.due_at || '9999')),
    [tasks]
  );
  const completedTasks = useMemo(
    () => tasks.filter((t) => t.status === 'completed').slice(0, 10),
    [tasks]
  );
  const overdueTasks = useMemo(
    () =>
      tasks
        .filter((t) => isOverdue(t.due_at, t.status))
        .sort((a, b) => (a.due_at || '').localeCompare(b.due_at || '')),
    [tasks]
  );

  const queueItems = useMemo(() => {
    if (queueTab === 'overdue') return overdueTasks;
    if (queueTab === 'pending') return pendingTasks;
    if (queueTab === 'completed') return completedTasks;
    return todayTasks;
  }, [queueTab, todayTasks, overdueTasks, pendingTasks, completedTasks]);

  const todayTotalItems = todayTasks.length + habits.length;
  const todayDoneItems =
    todayTasks.filter((t) => t.status === 'completed').length +
    habits.filter((h) => h.today_status === 'completed').length;
  const executionPct = todayTotalItems > 0 ? Math.round((todayDoneItems / todayTotalItems) * 100) : 0;

  const habitsDoneCount = habits.filter((h) => h.today_status === 'completed').length;
  const habitsPct = habits.length > 0 ? Math.round((habitsDoneCount / habits.length) * 100) : 0;

  const activeProjects = projects.filter((p) => p.status === 'active');
  const spotlightProject = activeProjects[0] || projects[0] || null;
  const learningPendingCount = pendingTasks.filter((t) => t.category_slug === 'learning').length;
  const activeJobsCount = jobs.filter((j) => j.status === 'saved' || j.status === 'applied' || j.status === 'interview').length;
  const interviewsCount = jobs.filter((j) => j.status === 'interview').length;

  const sideTargetMax = sidePulse?.monthly_target_max_inr || 30000;
  const sideProgressPct = sidePulse ? Math.min(100, Math.max(0, Math.round((sidePulse.month_net_inr / sideTargetMax) * 100))) : 0;

  const nlPreview = useMemo(() => previewNaturalCommand(nlCapture), [nlCapture]);
  const speechCap = useMemo(() => getSpeechCapability(), []);

  const handleLoadStarter = async () => {
    await api.post('/settings/seed-demo');
    await refreshAll();
    pushToast({ title: 'Starter Board Added', body: 'Added curated sample tasks, habits, and project.', type: 'success' });
  };

  const handleToggleHabit = async (habitId: string, done: boolean) => {
    await api.post(`/habits/${habitId}/log`, {
      completed_count: done ? 0 : 1,
      status: done ? 'missed' : 'completed',
    });
    await refreshHabits();
  };

  const runSmartCommand = async (commandText: string) => {
    if (!commandText.trim() || nlBusy) return;
    setNlBusy(true);
    try {
      const res = await api.post<AiChatResponse>('/ai/chat', {
        message: commandText.trim(),
        session_id: 'default',
      });
      setNlCapture('');
      if (res.created_tasks.length > 0 || res.updated_tasks.length > 0) {
        await refreshTasks();
      }
      pushToast({
        title: res.needs_clarification ? 'Need Quick Clarification' : 'Pinned to Your Day',
        body: res.reply.replace(/\*\*/g, ''),
        type: res.needs_clarification ? 'info' : 'success',
      });
      if (res.needs_clarification || res.needs_confirmation) {
        setActiveNav('assistant');
      }
    } catch (err) {
      pushToast({
        title: 'Assistant Error',
        body: err instanceof Error ? err.message : 'Could not run command',
        type: 'error',
      });
    } finally {
      setNlBusy(false);
    }
  };

  const handleQuickNaturalCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSmartCommand(nlCapture);
  };

  const handleToggleHeroVoice = () => {
    if (listening) {
      stopVoiceRef.current?.();
      setListening(false);
      return;
    }
    if (!speechCap.sttSupported) {
      setActiveNav('assistant');
      pushToast({ title: 'Voice Assistant', body: speechCap.note, type: 'info' });
      return;
    }
    setListening(true);
    let latestTranscript = '';
    stopVoiceRef.current = startVoiceRecognition(
      (text, isFinal) => {
        latestTranscript = text;
        setNlCapture(text);
        if (isFinal && text.trim()) {
          setListening(false);
          void runSmartCommand(text);
        }
      },
      (errMsg) => {
        pushToast({ title: 'Microphone Notice', body: errMsg, type: 'error' });
        setListening(false);
      },
      () => {
        setListening(false);
        if (latestTranscript.trim() && !nlBusy) {
          setNlCapture(latestTranscript);
        }
      }
    );
  };

  const handleAutoFitPlan = async () => {
    if (!plan || plan.proposed_reschedules.length === 0) return;
    const hasProtected = plan.proposed_reschedules.some((m) => m.is_protected_deadline);
    if (hasProtected && !window.confirm('Some overdue items have protected deadlines. Reschedule them into open slots today?')) {
      return;
    }
    const res = await api.post<{ updated_count: number }>('/planner/apply-reschedule', {
      moves: plan.proposed_reschedules.map((m) => ({
        task_id: m.task_id,
        proposed_start_utc: m.proposed_start_utc,
        proposed_due_utc: m.proposed_due_utc,
      })),
    });
    await refreshTasks();
    pushToast({
      title: 'Schedule Rebalanced',
      body: `Moved ${res.updated_count} task(s) into open slots.`,
      type: 'success',
    });
  };

  const nextTaskObj = plan?.next_recommended
    ? tasks.find((t) => t.id === plan.next_recommended?.task_id)
    : undefined;

  const chartTooltipStyle: React.CSSProperties = {
    background: isDark ? '#201c19' : '#ffffff',
    border: '1px solid rgba(45,38,32,0.14)',
    borderRadius: 12,
    fontSize: 12,
    color: isDark ? '#f6f1ea' : '#1f1b17',
  };

  return (
    <div>
      {/* Calm Editorial Moodboard Header */}
      <section className="moodboard-hero">
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {dateText} · {clockText}
            </div>
            <h1 className="editorial-title" style={{ fontSize: 32, margin: '4px 0 4px', lineHeight: 1.15 }}>
              {getGreeting(tz)},{' '}
              <span className="brand-gradient-text">curate your day.</span>
            </h1>
            <div className="muted">
              {todayTotalItems === 0
                ? 'A calm canvas awaits. Pin a task, habit, or reminder below.'
                : `${todayDoneItems} of ${todayTotalItems} daily tasks & habits done (${executionPct}% complete).`}
            </div>
          </div>

          <div className="flex-wrap">
            <button type="button" className="chip-btn" onClick={() => setQueueTab('today')}>
              Today <strong>{todayTasks.length}</strong>
            </button>
            <button type="button" className="chip-btn" onClick={() => setQueueTab('pending')}>
              Pending <strong>{pendingTasks.length}</strong>
            </button>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setQueueTab('overdue')}
              style={overdueTasks.length > 0 ? { background: 'var(--danger-soft)', color: 'var(--danger)' } : undefined}
            >
              Overdue <strong>{overdueTasks.length}</strong>
            </button>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setQueueTab('completed')}
              style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
            >
              Done <strong>{completedTasks.length}</strong>
            </button>
          </div>
        </div>

        {/* Rounded Pinterest-Style Smart Capture Bar */}
        <form onSubmit={handleQuickNaturalCapture} style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          <input
            className="input"
            style={{ borderRadius: 999, paddingLeft: 18 }}
            value={nlCapture}
            onChange={(e) => setNlCapture(e.target.value)}
            placeholder={listening ? 'Listening... speak your reminder' : 'Pin anything to your day: "Remind me to revise Python at 8 PM"...'}
          />
          <button
            type="button"
            className={`btn btn-icon ${listening ? 'mic-btn-active' : ''}`}
            onClick={handleToggleHeroVoice}
            title={listening ? 'Stop voice capture' : 'Speak reminder'}
            aria-label="Voice input"
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
          <button type="submit" className="btn btn-primary" disabled={nlBusy || !nlCapture.trim()}>
            <Wand2 size={15} />
            <span>{nlBusy ? 'Pinning...' : 'Pin It'}</span>
          </button>
          <button type="button" className="btn btn-icon" onClick={() => setQuickAddOpen(true)} title="Detailed Task Modal">
            <Plus size={16} />
          </button>
        </form>

        {nlPreview ? (
          <div className="nlp-preview-strip">
            <span>Detected:</span>
            <span className="badge badge-medium">{nlPreview.category}</span>
            <span className="badge badge-low">{nlPreview.priority}</span>
            <span className="badge badge-low">{nlPreview.recurrence}</span>
            {nlPreview.followUp && <span className="badge badge-high">{nlPreview.followUp}</span>}
          </div>
        ) : (
          <div className="nlp-preview-strip">
            <button type="button" className="chip-btn" onClick={() => runSmartCommand('Remind me to drink water in 30 minutes')}>
              <Droplets size={12} /> Water +30m
            </button>
            <button type="button" className="chip-btn" onClick={() => runSmartCommand('Remind me to eat lunch at 1 PM')}>
              <Utensils size={12} /> Lunch 1 PM
            </button>
            <button type="button" className="chip-btn" onClick={() => setActiveNav('side_business')}>
              <IndianRupee size={12} /> Extra Money
            </button>
            {overdueTasks.length > 0 && plan && plan.proposed_reschedules.length > 0 && (
              <button
                type="button"
                className="chip-btn"
                style={{ background: 'var(--pin-blush)', color: 'var(--danger)' }}
                onClick={handleAutoFitPlan}
              >
                <AlertTriangle size={12} /> Auto-Fit {overdueTasks.length} Overdue
              </button>
            )}
            {tasks.length === 0 && habits.length === 0 && (
              <button type="button" className="chip-btn" style={{ background: 'var(--pin-sage)', color: 'var(--success)' }} onClick={handleLoadStarter}>
                <Sparkles size={12} /> Load Starter Board
              </button>
            )}
          </div>
        )}
      </section>

      {/* Pinterest Masonry Pinboard */}
      <div className="pinboard-masonry">
        {/* PIN 1: Focus Spotlight */}
        <article className="pin-card">
          <div className="pin-cap pin-cap-blush">
            <span className="pin-kicker">Next Focus Pin</span>
            <Sparkles size={15} color="var(--accent)" />
          </div>
          <div className="pin-body">
            {plan?.next_recommended ? (
              <>
                <h3 className="editorial-title" style={{ margin: '0 0 6px', fontSize: 21 }}>
                  {plan.next_recommended.title}
                </h3>
                <div className="muted" style={{ marginBottom: 14 }}>{plan.next_recommended.reason}</div>
                {nextTaskObj && (
                  <div className="flex-wrap">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => startFocus(nextTaskObj)}>
                      <Play size={13} /> Focus {Math.min(60, Math.max(15, nextTaskObj.estimated_minutes || 25))}m
                    </button>
                    <button type="button" className="btn btn-sm btn-success" onClick={() => completeTask(nextTaskObj.id)}>
                      <Check size={13} /> Done
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="muted">
                All caught up! Pin a new goal above or inspect your <strong>Reports</strong> board.
              </div>
            )}
            {plan && plan.conflicts.length > 0 && (
              <div style={{ marginTop: 12, fontSize: 12, color: 'var(--warning)' }}>
                Overlap: "{plan.conflicts[0].task_a_title}" & "{plan.conflicts[0].task_b_title}" ({plan.conflicts[0].overlap_minutes}m)
              </div>
            )}
          </div>
        </article>

        {/* PIN 2: Daily Agenda Checklist */}
        <article className="pin-card">
          <div className="pin-cap pin-cap-sand">
            <span className="pin-kicker">Daily Agenda</span>
            <button type="button" className="btn btn-xs" onClick={() => setActiveNav(queueTab === 'today' ? 'calendar' : 'tasks')}>
              View Board
            </button>
          </div>
          <div className="pin-body">
            <div className="segment-pills" style={{ marginBottom: 12 }}>
              <button type="button" className={`segment-pill ${queueTab === 'today' ? 'active' : ''}`} onClick={() => setQueueTab('today')}>
                Today ({todayTasks.length})
              </button>
              <button type="button" className={`segment-pill ${queueTab === 'overdue' ? 'active' : ''}`} onClick={() => setQueueTab('overdue')}>
                Overdue ({overdueTasks.length})
              </button>
              <button type="button" className={`segment-pill ${queueTab === 'pending' ? 'active' : ''}`} onClick={() => setQueueTab('pending')}>
                Pending ({pendingTasks.length})
              </button>
              <button type="button" className={`segment-pill ${queueTab === 'completed' ? 'active' : ''}`} onClick={() => setQueueTab('completed')}>
                Done
              </button>
            </div>

            {queueItems.length === 0 ? (
              <div className="empty-state">
                {queueTab === 'overdue' ? 'Zero overdue tasks.' : 'Nothing pinned in this filter yet.'}
              </div>
            ) : (
              <div className="row-stack" style={{ gap: 8 }}>
                {queueItems.slice(0, 6).map((t) => {
                  const done = t.status === 'completed';
                  const overdue = isOverdue(t.due_at, t.status);
                  return (
                    <div key={t.id} className="pin-check-row">
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, minWidth: 0, flex: 1 }}>
                        <button
                          type="button"
                          className={`btn btn-icon btn-xs ${done ? 'btn-success' : ''}`}
                          style={{ width: 24, height: 24, flexShrink: 0, marginTop: 1 }}
                          onClick={() => !done && completeTask(t.id)}
                          disabled={done}
                          title={done ? 'Completed' : 'Mark complete'}
                        >
                          <Check size={12} />
                        </button>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <span className={`task-title ${done ? 'done' : ''}`} onClick={() => setSelectedTask(t)}>
                            {t.title}
                          </span>
                          <div className="task-meta">
                            {t.category_name && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <span className="cat-dot" style={{ background: t.category_color || 'var(--accent)' }} />
                                {t.category_name}
                              </span>
                            )}
                            {t.due_at && (
                              <span className="mono-num" style={{ color: overdue ? 'var(--danger)' : undefined }}>
                                {queueTab === 'today' ? formatLocalTime(t.due_at, tz) : formatLocalDateTime(t.due_at, tz)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {!done && (
                        <div className="flex-wrap" style={{ gap: 4 }}>
                          <button type="button" className="btn btn-xs" onClick={() => startFocus(t)} title="Focus">
                            <Play size={11} />
                          </button>
                          <button type="button" className="btn btn-xs" onClick={() => snoozeTask(t.id, 30)} title="Snooze 30m">
                            <AlarmClock size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </article>

        {/* PIN 3: Executive AI Note */}
        <div className="pin-card" style={{ padding: 0 }}>
          <AiChatWidget compact />
        </div>

        {/* PIN 4: Extra Money & Side Business Board */}
        <article className="pin-card" style={{ cursor: 'pointer' }} onClick={() => setActiveNav('side_business')}>
          <div className="pin-cap pin-cap-sage">
            <span className="pin-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IndianRupee size={13} /> Extra Money Board
            </span>
            <ArrowUpRight size={15} color="var(--success)" />
          </div>
          <div className="pin-body">
            <div className="editorial-title" style={{ fontSize: 30, lineHeight: 1.1 }}>
              {formatInr(sidePulse?.month_net_inr ?? 0)}
            </div>
            <div className="muted" style={{ marginTop: 4, marginBottom: 12 }}>
              This month vs {formatInr(sidePulse?.monthly_target_max_inr ?? 30000)} goal · {sidePulse?.pipeline_count ?? 0} leads in pipeline
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${sideProgressPct}%`, background: 'var(--success)' }} />
            </div>
          </div>
        </article>

        {/* PIN 5: Daily Habits Board */}
        <article className="pin-card">
          <div className="pin-cap pin-cap-sage">
            <span className="pin-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Flame size={13} color="var(--warning)" /> Daily Rituals ({habitsDoneCount}/{habits.length})
            </span>
            <button type="button" className="btn btn-xs" onClick={() => setActiveNav('habits')}>
              Edit
            </button>
          </div>
          <div className="pin-body">
            {habits.length > 0 && (
              <div className="progress-track" style={{ marginBottom: 12, height: 6 }}>
                <div className="progress-fill" style={{ width: `${habitsPct}%`, background: 'var(--success)' }} />
              </div>
            )}
            {habits.length === 0 ? (
              <div className="muted">No habits pinned yet.</div>
            ) : (
              <div className="habit-pill-grid">
                {habits.slice(0, 8).map((h) => {
                  const done = h.today_status === 'completed';
                  return (
                    <button
                      key={h.id}
                      type="button"
                      className={`habit-pill ${done ? 'done' : ''}`}
                      onClick={() => handleToggleHabit(h.id, done)}
                    >
                      {done ? <Check size={13} /> : <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--text-muted)' }} />}
                      <span>{h.title}</span>
                      <span className="mono-num" style={{ fontSize: 11 }}>{h.current_streak}d</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </article>

        {/* PIN 6: Open Windows & Smart Planner */}
        <article className="pin-card">
          <div className="pin-cap pin-cap-sky">
            <span className="pin-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CalendarClock size={13} /> Open Windows
            </span>
            {plan && plan.proposed_reschedules.length > 0 && (
              <button type="button" className="btn btn-xs btn-primary" onClick={handleAutoFitPlan}>
                Auto-Fit {plan.proposed_reschedules.length}
              </button>
            )}
          </div>
          <div className="pin-body row-stack" style={{ gap: 8 }}>
            {!plan || plan.available_slots.length === 0 ? (
              <div className="muted">No open windows left today.</div>
            ) : (
              plan.available_slots.slice(0, 4).map((s, idx) => (
                <div key={idx} className="pin-check-row">
                  <span className="mono-num" style={{ fontSize: 12.5 }}>{s.start_local} – {s.end_local}</span>
                  <span className="badge badge-low">{s.duration_minutes}m free</span>
                </div>
              ))
            )}
          </div>
        </article>

        {/* PIN 7: Projects, Learning & Career */}
        <article className="pin-card">
          <div className="pin-cap pin-cap-lav">
            <span className="pin-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FolderKanban size={13} /> Projects & Growth
            </span>
            <button type="button" className="btn btn-xs" onClick={() => setActiveNav('projects')}>Open</button>
          </div>
          <div className="pin-body row-stack" style={{ gap: 12 }}>
            {spotlightProject ? (
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{spotlightProject.title}</div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                  {spotlightProject.completion_percent}% complete · {activeProjects.length} active project(s)
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${spotlightProject.completion_percent}%` }} />
                </div>
              </div>
            ) : (
              <div className="muted">No active projects pinned yet.</div>
            )}

            <div className="flex-between" style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
              <div className="muted" style={{ fontSize: 12.5 }}>
                <BookOpen size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                {learningPendingCount} study ·{' '}
                <Briefcase size={13} style={{ verticalAlign: 'middle', margin: '0 4px' }} />
                {activeJobsCount} jobs ({interviewsCount} interview)
              </div>
              <div className="flex-wrap" style={{ gap: 4 }}>
                <button type="button" className="btn btn-xs" onClick={() => setActiveNav('learning')}>Study</button>
                <button type="button" className="btn btn-xs" onClick={() => setActiveNav('career')}>Jobs</button>
              </div>
            </div>
          </div>
        </article>

        {/* PIN 8: Weekly Rhythm Chart + Daily Note */}
        <article className="pin-card">
          <div className="pin-cap pin-cap-sand">
            <span className="pin-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <TrendingUp size={13} /> Weekly Flow ({weekly?.total_completed_week ?? 0} done)
            </span>
            <div className="segment-pills">
              <button type="button" className={`segment-pill ${briefMode === 'morning' ? 'active' : ''}`} onClick={() => setBriefMode('morning')}>
                <Sun size={11} /> AM
              </button>
              <button type="button" className={`segment-pill ${briefMode === 'evening' ? 'active' : ''}`} onClick={() => setBriefMode('evening')}>
                <Moon size={11} /> PM
              </button>
            </div>
          </div>
          <div className="pin-body">
            <div style={{ width: '100%', height: 155 }}>
              <ResponsiveContainer>
                <AreaChart data={weekly?.days || []}>
                  <defs>
                    <linearGradient id="pinTerracotta" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#e60023" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#e60023" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="day" stroke="#988f85" fontSize={11.5} />
                  <YAxis stroke="#988f85" fontSize={11.5} allowDecimals={false} />
                  <Tooltip contentStyle={chartTooltipStyle} />
                  <Area type="monotone" dataKey="completed" name="Completed" stroke="#e60023" strokeWidth={2.2} fill="url(#pinTerracotta)" />
                  <Area type="monotone" dataKey="scheduled" name="Scheduled" stroke="#3f7d64" strokeWidth={1.8} fill="transparent" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            {brief?.summary_text && (
              <div
                style={{
                  marginTop: 10,
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: 'var(--bg-elevated)',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
                onClick={() => setActiveNav('reports')}
              >
                {brief.summary_text}
              </div>
            )}
          </div>
        </article>

        {/* PIN 9: Upcoming Reminders */}
        <article className="pin-card">
          <div className="pin-cap pin-cap-blush">
            <span className="pin-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Bell size={13} /> Upcoming Reminders ({reminders.length})
            </span>
            <button type="button" className="btn btn-xs" onClick={() => setActiveNav('notifications')}>All</button>
          </div>
          <div className="pin-body">
            {reminders.length === 0 ? (
              <div className="muted">No upcoming reminders queued.</div>
            ) : (
              <div className="row-stack" style={{ gap: 7 }}>
                {reminders.slice(0, 5).map((r) => {
                  const linkedTask = tasks.find((t) => t.id === r.task_id);
                  return (
                    <div
                      key={r.id}
                      className="pin-check-row"
                      style={{ cursor: linkedTask ? 'pointer' : 'default' }}
                      onClick={() => linkedTask && setSelectedTask(linkedTask)}
                    >
                      <span style={{ fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.task_title}
                      </span>
                      <span className="muted mono-num" style={{ fontSize: 11.5, flexShrink: 0 }}>
                        {formatLocalDateTime(r.scheduled_at, tz)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </article>
      </div>
    </div>
  );
};
