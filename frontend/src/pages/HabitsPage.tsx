import React, { useState } from 'react';
import { Check, Flame, Plus, Trash2, X } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';

export const HabitsPage: React.FC = () => {
  const { habits, refreshHabits, pushToast } = useApp();
  const [title, setTitle] = useState('');
  const [frequency, setFrequency] = useState<'daily' | 'weekdays'>('daily');
  const [preferredTime, setPreferredTime] = useState('07:00');
  const [targetPerDay, setTargetPerDay] = useState(1);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await api.post('/habits', {
        title: title.trim(),
        frequency,
        target_days: frequency === 'weekdays' ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5, 6],
        preferred_time: preferredTime,
        target_per_day: Number(targetPerDay) || 1,
      });
      setTitle('');
      await refreshHabits();
      pushToast({ title: 'Habit Added', body: 'Daily habit tracking enabled.', type: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', body: err instanceof Error ? err.message : 'Could not create habit', type: 'error' });
    }
  };

  const handleLog = async (habitId: string, status: 'completed' | 'missed', target: number) => {
    await api.post(`/habits/${habitId}/log`, {
      completed_count: status === 'completed' ? target : 0,
      status,
    });
    await refreshHabits();
  };

  const handleDelete = async (habitId: string) => {
    await api.delete(`/habits/${habitId}`);
    await refreshHabits();
  };

  const chartData = habits.map((h) => ({
    name: h.title.length > 16 ? `${h.title.slice(0, 15)}…` : h.title,
    weekly: h.weekly_completions,
    streak: h.current_streak,
  }));

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Habit Tracker</h2>
        <div className="muted">Track daily routines, hydration, exercise, sleep, and study streaks.</div>
      </div>

      <div className="card">
        <form onSubmit={handleCreate} className="grid-4" style={{ alignItems: 'end' }}>
          <div>
            <label className="field-label">New Habit</label>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Drink 8 glasses of water"
              required
            />
          </div>
          <div>
            <label className="field-label">Frequency</label>
            <select className="select" value={frequency} onChange={(e) => setFrequency(e.target.value as 'daily' | 'weekdays')}>
              <option value="daily">Daily</option>
              <option value="weekdays">Weekdays</option>
            </select>
          </div>
          <div>
            <label className="field-label">Preferred Time & Target/Day</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="time" className="input" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} />
              <input type="number" className="input" min={1} max={20} value={targetPerDay} onChange={(e) => setTargetPerDay(Number(e.target.value))} style={{ width: 78 }} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">
            <Plus size={15} /> Add Habit
          </button>
        </form>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Active Habits ({habits.length})</h3>
          </div>
          {habits.length === 0 ? (
            <div className="empty-state">No habits yet. Add Wake up, Exercise, Drink Water, Study, or Sleep above.</div>
          ) : (
            <div className="row-stack">
              {habits.map((h) => {
                const done = h.today_status === 'completed';
                const missed = h.today_status === 'missed';
                return (
                  <div key={h.id} className="task-row">
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{h.title}</div>
                      <div className="task-meta">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--warning)' }}>
                          <Flame size={13} /> {h.current_streak}d streak (best {h.best_streak}d)
                        </span>
                        <span>{h.weekly_completions}/7 this week</span>
                        <span>{h.preferred_time}</span>
                      </div>
                    </div>
                    <div className="flex-wrap">
                      <button
                        className={`btn btn-sm ${done ? 'btn-success' : ''}`}
                        onClick={() => handleLog(h.id, 'completed', h.target_per_day)}
                      >
                        <Check size={13} /> {done ? 'Completed' : 'Mark Done'}
                      </button>
                      <button
                        className={`btn btn-sm ${missed ? 'btn-danger' : ''}`}
                        onClick={() => handleLog(h.id, 'missed', 0)}
                      >
                        <X size={13} /> Missed
                      </button>
                      <button className="btn btn-sm btn-danger" onClick={() => handleDelete(h.id)} aria-label="Delete habit">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Weekly Completions & Streaks</h3>
          </div>
          {habits.length === 0 ? (
            <div className="empty-state">Add habits to visualize your 7-day consistency.</div>
          ) : (
            <div style={{ width: '100%', height: 280 }}>
              <ResponsiveContainer>
                <BarChart data={chartData}>
                  <XAxis dataKey="name" stroke="#64748b" fontSize={11.5} />
                  <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="weekly" name="Days Done (7d)" fill="#3f7d64" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="streak" name="Current Streak" fill="#e60023" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
