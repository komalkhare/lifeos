import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type { Priority, RecurrenceRule } from '../types';

export const QuickAddModal: React.FC = () => {
  const {
    quickAddOpen,
    setQuickAddOpen,
    categories,
    projects,
    preferences,
    refreshTasks,
    refreshProjects,
    pushToast,
  } = useApp();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categorySlug, setCategorySlug] = useState('personal');
  const [priority, setPriority] = useState<Priority>('medium');
  const [dueLocal, setDueLocal] = useState('');
  const [estimatedMinutes, setEstimatedMinutes] = useState(30);
  const [followUp, setFollowUp] = useState<string>(String(preferences?.default_follow_up_minutes || 30));
  const [beforeMins, setBeforeMins] = useState(preferences?.default_reminder_before_minutes || 15);
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [projectId, setProjectId] = useState('');
  const [externalLink, setExternalLink] = useState('');
  const [protectedDeadline, setProtectedDeadline] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (quickAddOpen && preferences) {
      setFollowUp(String(preferences.default_follow_up_minutes || 30));
      setBeforeMins(preferences.default_reminder_before_minutes || 15);
    }
  }, [quickAddOpen, preferences]);

  if (!quickAddOpen) return null;

  const setPresetTime = (mode: 'in30' | 'today13' | 'today18' | 'today20' | 'tomorrow930') => {
    const d = new Date();
    if (mode === 'in30') {
      d.setMinutes(d.getMinutes() + 30);
    } else if (mode === 'today13') {
      d.setHours(13, 0, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    } else if (mode === 'today18') {
      d.setHours(18, 0, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    } else if (mode === 'today20') {
      d.setHours(20, 0, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    } else if (mode === 'tomorrow930') {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 30, 0, 0);
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    setDueLocal(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await api.post('/tasks', {
        title: title.trim(),
        description: description.trim(),
        category_slug: categorySlug,
        priority,
        due_at: dueLocal ? `${dueLocal}:00` : null,
        estimated_minutes: Number(estimatedMinutes) || 30,
        reminder_enabled: Boolean(dueLocal),
        reminder_before_minutes: Number(beforeMins) || 0,
        follow_up_interval_minutes: followUp ? Number(followUp) : null,
        recurrence_rule: recurrence,
        project_id: projectId || null,
        external_link: externalLink.trim(),
        is_protected_deadline: protectedDeadline,
      });
      await Promise.all([refreshTasks(), refreshProjects()]);
      pushToast({ title: 'Task Created', body: `"${title.trim()}" added with reminders configured.`, type: 'success' });
      setTitle('');
      setDescription('');
      setDueLocal('');
      setExternalLink('');
      setQuickAddOpen(false);
    } catch (err) {
      pushToast({
        title: 'Failed to create task',
        body: err instanceof Error ? err.message : 'Unknown error',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setQuickAddOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h3 className="card-title">Quick Add Task</h3>
          <button className="btn btn-icon btn-sm" onClick={() => setQuickAddOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="row-stack">
          <div>
            <label className="field-label">Task Title *</label>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Complete Python Chapter 4"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="field-label">Description / Notes</label>
            <textarea
              className="textarea"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional details or checklist..."
            />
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

          <div className="grid-2">
            <div>
              <label className="field-label">Due Date & Time ({preferences?.timezone || 'Asia/Kolkata'})</label>
              <input
                type="datetime-local"
                className="input"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
              />
              <div className="flex-wrap" style={{ marginTop: 6 }}>
                <button type="button" className="chip-btn" onClick={() => setPresetTime('in30')}>In 30m</button>
                <button type="button" className="chip-btn" onClick={() => setPresetTime('today18')}>6:00 PM</button>
                <button type="button" className="chip-btn" onClick={() => setPresetTime('today20')}>8:00 PM</button>
                <button type="button" className="chip-btn" onClick={() => setPresetTime('tomorrow930')}>Tomorrow 9:30 AM</button>
              </div>
            </div>
            <div>
              <label className="field-label">Estimated Duration (minutes)</label>
              <input
                type="number"
                className="input"
                min={5}
                max={480}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="grid-3">
            <div>
              <label className="field-label">Remind Before (min)</label>
              <input
                type="number"
                className="input"
                min={0}
                max={240}
                value={beforeMins}
                onChange={(e) => setBeforeMins(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="field-label">Follow-up Interval</label>
              <select className="select" value={followUp} onChange={(e) => setFollowUp(e.target.value)}>
                <option value="">Off</option>
                <option value="15">Every 15 min</option>
                <option value="30">Every 30 min</option>
                <option value="60">Every 60 min</option>
                <option value="120">Every 120 min</option>
              </select>
            </div>
            <div>
              <label className="field-label">Recurrence</label>
              <select className="select" value={recurrence} onChange={(e) => setRecurrence(e.target.value as RecurrenceRule)}>
                <option value="none">One-time</option>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
          </div>

          <div className="grid-2">
            <div>
              <label className="field-label">Link to Project (optional)</label>
              <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Reference Link (optional)</label>
              <input
                className="input"
                value={externalLink}
                onChange={(e) => setExternalLink(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={protectedDeadline}
              onChange={(e) => setProtectedDeadline(e.target.checked)}
            />
            Protect this deadline (never auto-move without confirmation)
          </label>

          <div className="flex-between" style={{ marginTop: 6 }}>
            <button type="button" className="btn" onClick={() => setQuickAddOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Saving...' : 'Create Task & Schedule Reminders'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
