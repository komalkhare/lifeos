import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Download, Repeat } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatLocalTime, isOverdue, isSameLocalDay } from '../lib/time';
import type { Task } from '../types';

type CalMode = 'daily' | 'weekly' | 'monthly';

export const CalendarPage: React.FC = () => {
  const { tasks, preferences, setSelectedTask, setQuickAddOpen, pushToast } = useApp();
  const tz = preferences?.timezone || 'Asia/Kolkata';
  const [mode, setMode] = useState<CalMode>('weekly');
  const [cursorDate, setCursorDate] = useState(() => new Date());

  const stepDate = (dir: -1 | 1) => {
    const d = new Date(cursorDate);
    if (mode === 'daily') d.setDate(d.getDate() + dir);
    else if (mode === 'weekly') d.setDate(d.getDate() + dir * 7);
    else d.setMonth(d.getMonth() + dir);
    setCursorDate(d);
  };

  const days = useMemo(() => {
    if (mode === 'daily') return [cursorDate];
    if (mode === 'weekly') {
      const start = new Date(cursorDate);
      const day = start.getDay();
      const diff = day === 0 ? -6 : 1 - day; // Monday start
      start.setDate(start.getDate() + diff);
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return d;
      });
    }
    // Monthly grid
    const first = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const offset = first.getDay() === 0 ? 6 : first.getDay() - 1;
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - offset);
    return Array.from({ length: 35 }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      return d;
    });
  }, [cursorDate, mode]);

  const tasksForDay = (d: Date): Task[] =>
    tasks
      .filter((t) => t.status !== 'cancelled' && isSameLocalDay(t.due_at, d, tz))
      .sort((a, b) => (a.due_at || '').localeCompare(b.due_at || ''));

  const headerLabel = new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    day: mode === 'daily' ? 'numeric' : undefined,
  }).format(cursorDate);

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div className="flex-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Calendar & Time Blocks</h2>
          <div className="muted">Daily, weekly, and monthly task schedule with deadline & overdue indicators.</div>
        </div>
        <div className="flex-wrap">
          <button
            className="btn btn-sm"
            onClick={async () => {
              try {
                await api.download('/calendar/ics', 'my-life-os.ics');
              } catch (err) {
                pushToast({ title: 'Export Failed', body: err instanceof Error ? err.message : 'Unable to export .ics', type: 'error' });
              }
            }}
          >
            <Download size={14} /> Export .ICS
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => setQuickAddOpen(true)}>
            + Schedule Task
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: 14 }}>
        <div className="flex-between" style={{ flexWrap: 'wrap' }}>
          <div className="flex-wrap">
            <button className="btn btn-icon btn-sm" onClick={() => stepDate(-1)}><ChevronLeft size={16} /></button>
            <button className="btn btn-sm" onClick={() => setCursorDate(new Date())}>Today</button>
            <button className="btn btn-icon btn-sm" onClick={() => stepDate(1)}><ChevronRight size={16} /></button>
            <span style={{ fontWeight: 600, marginLeft: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CalendarIcon size={16} /> {headerLabel}
            </span>
          </div>

          <div className="flex-wrap">
            {(['daily', 'weekly', 'monthly'] as CalMode[]).map((m) => (
              <button
                key={m}
                className={`btn btn-sm ${mode === m ? 'btn-primary' : ''}`}
                onClick={() => setMode(m)}
              >
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {mode === 'daily' && (
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 12 }}>
            {days[0].toLocaleDateString('en-IN', { weekday: 'long', month: 'short', day: 'numeric' })}
          </h3>
          {tasksForDay(days[0]).length === 0 ? (
            <div className="empty-state">No time blocks scheduled for this day.</div>
          ) : (
            <div className="row-stack">
              {tasksForDay(days[0]).map((t) => {
                const overdue = isOverdue(t.due_at, t.status);
                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTask(t)}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--bg-elevated)',
                      borderLeft: `4px solid ${overdue ? 'var(--danger)' : t.category_color || 'var(--accent)'}`,
                      cursor: 'pointer',
                    }}
                  >
                    <div className="flex-between">
                      <strong>{t.title}</strong>
                      <span className={`badge badge-${t.priority}`}>{t.priority}</span>
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      {formatLocalTime(t.start_at, tz)} – {formatLocalTime(t.due_at, tz)} ({t.estimated_minutes}m)
                      {t.recurrence_rule !== 'none' && ` · Repeats ${t.recurrence_rule}`}
                      {overdue && ' · OVERDUE'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {mode === 'weekly' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
          {days.map((d) => {
            const list = tasksForDay(d);
            const isToday = d.toDateString() === new Date().toDateString();
            return (
              <div key={d.toISOString()} className="card" style={{ padding: 12, borderColor: isToday ? 'var(--accent)' : undefined }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10, color: isToday ? 'var(--accent-hover)' : undefined }}>
                  {d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                </div>
                <div className="row-stack" style={{ gap: 7 }}>
                  {list.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Open</div>
                  ) : (
                    list.map((t) => (
                      <div
                        key={t.id}
                        onClick={() => setSelectedTask(t)}
                        style={{
                          padding: '7px 9px',
                          borderRadius: 8,
                          background: 'var(--bg-elevated)',
                          borderLeft: `3px solid ${isOverdue(t.due_at, t.status) ? 'var(--danger)' : t.category_color || 'var(--accent)'}`,
                          fontSize: 12,
                          cursor: 'pointer',
                          opacity: t.status === 'completed' ? 0.6 : 1,
                        }}
                      >
                        <div style={{ fontWeight: 600, textDecoration: t.status === 'completed' ? 'line-through' : 'none' }}>
                          {t.title}
                        </div>
                        <div style={{ color: 'var(--text-muted)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span>{formatLocalTime(t.due_at, tz)}</span>
                          {t.recurrence_rule !== 'none' && <Repeat size={11} />}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === 'monthly' && (
        <div className="card" style={{ padding: 12, overflowX: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(110px, 1fr))', gap: 6 }}>
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((lbl) => (
              <div key={lbl} style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', padding: 4 }}>{lbl}</div>
            ))}
            {days.map((d) => {
              const list = tasksForDay(d);
              const inMonth = d.getMonth() === cursorDate.getMonth();
              const isToday = d.toDateString() === new Date().toDateString();
              return (
                <div
                  key={d.toISOString()}
                  style={{
                    minHeight: 86,
                    padding: 6,
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: isToday ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                    opacity: inMonth ? 1 : 0.45,
                  }}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 4 }}>{d.getDate()}</div>
                  {list.slice(0, 3).map((t) => (
                    <div
                      key={t.id}
                      onClick={() => setSelectedTask(t)}
                      style={{
                        fontSize: 11,
                        padding: '2px 5px',
                        borderRadius: 5,
                        marginBottom: 3,
                        background: isOverdue(t.due_at, t.status) ? 'var(--danger-soft)' : 'var(--accent-soft)',
                        color: isOverdue(t.due_at, t.status) ? 'var(--danger)' : 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        cursor: 'pointer',
                      }}
                    >
                      {t.title}
                    </div>
                  ))}
                  {list.length > 3 && <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>+{list.length - 3} more</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
