import React, { useState } from 'react';
import { Briefcase, ExternalLink, ShieldCheck } from 'lucide-react';
import { TaskRow } from '../components/TaskRow';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';

export const OfficePage: React.FC = () => {
  const { tasks, preferences, updatePreferences, refreshTasks, pushToast } = useApp();
  const [portalUrl, setPortalUrl] = useState(preferences?.office_attendance_url || '');

  const officeTasks = tasks.filter((t) => t.category_slug === 'office' && t.status !== 'cancelled');

  const quickScheduleOfficeReminder = async (title: string, hour: number, minute: number, recurrence: 'weekdays' | 'none') => {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0);
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const dueStr = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(hour)}:${pad(minute)}:00`;

    await api.post('/tasks', {
      title,
      category_slug: 'office',
      priority: 'high',
      due_at: dueStr,
      estimated_minutes: 10,
      reminder_enabled: true,
      reminder_before_minutes: 10,
      follow_up_interval_minutes: 15,
      recurrence_rule: recurrence,
      external_link: portalUrl.trim(),
    });
    await refreshTasks();
    pushToast({ title: 'Office Reminder Scheduled', body: `${title} scheduled with follow-up alerts.`, type: 'success' });
  };

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Office & Professional Work</h2>
        <div className="muted">Attendance reminders, meetings, reports, emails, and work deadlines.</div>
      </div>

      <div className="card" style={{ borderColor: 'rgba(14,165,233,0.3)' }}>
        <div className="card-header">
          <h3 className="card-title"><ShieldCheck size={16} color="#0ea5e9" /> Authorized Attendance Portal & Quick Reminders</h3>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          For security and compliance, LifeOS never accesses or submits company attendance portals without authorized integration. Save your portal link for 1-click access when reminders fire.
        </p>

        <div className="grid-2" style={{ alignItems: 'end', marginBottom: 14 }}>
          <div>
            <label className="field-label">Authorized Office Attendance / HR Portal URL</label>
            <input
              className="input"
              value={portalUrl}
              onChange={(e) => setPortalUrl(e.target.value)}
              placeholder="https://portal.yourcompany.com/attendance"
            />
          </div>
          <div className="flex-wrap">
            <button
              className="btn"
              onClick={async () => {
                await updatePreferences({ office_attendance_url: portalUrl.trim() });
                pushToast({ title: 'Portal URL Saved', body: 'Saved authorized attendance link.', type: 'success' });
              }}
            >
              Save Link
            </button>
            {preferences?.office_attendance_url && (
              <a className="btn btn-primary" href={preferences.office_attendance_url} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> Open Attendance Portal
              </a>
            )}
          </div>
        </div>

        <div className="flex-wrap">
          <button className="btn btn-sm" onClick={() => quickScheduleOfficeReminder('Mark office attendance (Check-in)', 9, 30, 'weekdays')}>
            + Weekday 9:30 AM Check-in Reminder
          </button>
          <button className="btn btn-sm" onClick={() => quickScheduleOfficeReminder('Check out from office', 18, 30, 'weekdays')}>
            + Weekday 6:30 PM Check-out Reminder
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><Briefcase size={16} /> Office Tasks & Meetings ({officeTasks.length})</h3>
        </div>
        {officeTasks.length === 0 ? (
          <div className="empty-state">No office tasks yet. Schedule attendance, meetings, or reports above.</div>
        ) : (
          <div className="row-stack">
            {officeTasks.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
