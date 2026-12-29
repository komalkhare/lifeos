import React, { useEffect, useState } from 'react';
import { Bell, CalendarClock, Check, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatLocalDateTime, toDatetimeLocalInput } from '../lib/time';
import type { Priority, RecurrenceRule } from '../types';

export const TaskDetailModal: React.FC = () => {
  const {
    selectedTask,
    setSelectedTask,
    categories,
    preferences,
    refreshTasks,
    refreshProjects,
    completeTask,
    snoozeTask,
    pushToast,
  } = useApp();

  const tz = preferences?.timezone || 'Asia/Kolkata';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categorySlug, setCategorySlug] = useState('personal');
  const [priority, setPriority] = useState<Priority>('medium');
  const [dueLocal, setDueLocal] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (selectedTask) {
      setTitle(selectedTask.title);
      setDescription(selectedTask.description || '');
      setCategorySlug(selectedTask.category_slug || 'personal');
      setPriority(selectedTask.priority);
      setDueLocal(toDatetimeLocalInput(selectedTask.due_at, tz));
      setFollowUp(selectedTask.follow_up_interval_minutes ? String(selectedTask.follow_up_interval_minutes) : '');
      setRecurrence(selectedTask.recurrence_rule);
    }
  }, [selectedTask, tz]);

  if (!selectedTask) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch(`/tasks/${selectedTask.id}`, {
        title: title.trim(),
        description,
        category_slug: categorySlug,
        priority,
        due_at: dueLocal ? `${dueLocal}:00` : null,
        reminder_enabled: Boolean(dueLocal),
        follow_up_interval_minutes: followUp ? Number(followUp) : null,
        recurrence_rule: recurrence,
      });
      await Promise.all([refreshTasks(), refreshProjects()]);
      pushToast({ title: 'Task Updated', body: 'Schedule and reminders refreshed.', type: 'success' });
      setSelectedTask(null);
    } catch (err) {
      pushToast({ title: 'Update Error', body: err instanceof Error ? err.message : 'Failed', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickRescheduleTomorrow = async () => {
    const base = new Date();
    base.setDate(base.getDate() + 1);
    base.setHours(10, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    const localStr = `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T10:00:00`;
    await api.post(`/tasks/${selectedTask.id}/reschedule`, {
      new_due_at: localStr,
      reason: 'User rescheduled via modal',
    });
    await refreshTasks();
    pushToast({ title: 'Rescheduled', body: 'Old reminders cancelled and new reminder scheduled for tomorrow 10:00 AM.', type: 'success' });
    setSelectedTask(null);
  };

  return (
    <div className="modal-backdrop" onClick={() => setSelectedTask(null)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h3 className="card-title">Task Details & Reminders</h3>
          <button className="btn btn-icon btn-sm" onClick={() => setSelectedTask(null)}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave} className="row-stack">
          <div>
            <label className="field-label">Title</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>

          <div>
            <label className="field-label">Description</label>
            <textarea className="textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="grid-2">
            <div>
              <label className="field-label">Category</label>
              <select className="select" value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.slug}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Priority</label>
              <select className="select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>

          <div className="grid-3">
            <div>
              <label className="field-label">Due ({tz})</label>
              <input type="datetime-local" className="input" value={dueLocal} onChange={(e) => setDueLocal(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Follow-up</label>
              <select className="select" value={followUp} onChange={(e) => setFollowUp(e.target.value)}>
                <option value="">Off</option>
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="60">60 min</option>
                <option value="120">120 min</option>
              </select>
            </div>
            <div>
              <label className="field-label">Recurrence</label>
              <select className="select" value={recurrence} onChange={(e) => setRecurrence(e.target.value as RecurrenceRule)}>
                <option value="none">None</option>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
          </div>

          {selectedTask.status !== 'completed' && (
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Quick Actions</div>
              <div className="flex-wrap">
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  onClick={async () => {
                    await completeTask(selectedTask.id);
                    setSelectedTask(null);
                  }}
                >
                  <Check size={14} /> Complete
                </button>
                <button type="button" className="btn btn-sm" onClick={() => snoozeTask(selectedTask.id, 15)}>
                  Snooze 15m
                </button>
                <button type="button" className="btn btn-sm" onClick={() => snoozeTask(selectedTask.id, 30)}>
                  Snooze 30m
                </button>
                <button type="button" className="btn btn-sm" onClick={() => snoozeTask(selectedTask.id, 60)}>
                  Snooze 1h
                </button>
                <button type="button" className="btn btn-sm" onClick={handleQuickRescheduleTomorrow}>
                  <CalendarClock size={14} /> Tomorrow 10 AM
                </button>
              </div>
            </div>
          )}

          <div>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Bell size={13} /> Scheduled & Historical Reminders ({selectedTask.reminders.length})
            </div>
            {selectedTask.reminders.length === 0 ? (
              <div className="muted">No reminders scheduled.</div>
            ) : (
              <div className="row-stack" style={{ gap: 6, maxHeight: 120, overflowY: 'auto' }}>
                {selectedTask.reminders.map((r) => (
                  <div key={r.id} className="flex-between" style={{ fontSize: 12, padding: '5px 8px', background: 'var(--bg-elevated)', borderRadius: 8 }}>
                    <span>{r.reminder_type} — {formatLocalDateTime(r.scheduled_at, tz)}</span>
                    <span className="badge badge-low">{r.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex-between">
            <button type="button" className="btn" onClick={() => setSelectedTask(null)}>Close</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
