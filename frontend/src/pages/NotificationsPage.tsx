import React, { useEffect, useState } from 'react';
import { Bell, BellRing, CheckCheck, Play, Send } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import {
  getNotificationDiagnostics,
  requestAndSubscribeNotifications,
  showBrowserNotification,
} from '../lib/notifications';
import { formatLocalDateTime } from '../lib/time';

export const NotificationsPage: React.FC = () => {
  const { notifications, preferences, refreshNotifications, snoozeTask, pushToast } = useApp();
  const tz = preferences?.timezone || 'Asia/Kolkata';

  const [diag, setDiag] = useState(getNotificationDiagnostics);
  const [reminders, setReminders] = useState<Array<{
    id: string;
    task_id: string;
    task_title: string;
    reminder_type: string;
    scheduled_at: string;
    status: string;
    follow_up_interval_minutes?: number | null;
  }>>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadReminders = () => {
    api.get<typeof reminders>('/reminders?status_filter=all').then(setReminders).catch(() => {});
  };

  useEffect(() => {
    loadReminders();
  }, [notifications]);

  const handleEnableNotifications = async () => {
    const res = await requestAndSubscribeNotifications();
    setDiag(getNotificationDiagnostics());
    setStatusMessage(res.message);
  };

  const handleTestNotification = async () => {
    const res = await api.post<{ notification_id: string; delivered_push: boolean }>('/notifications/test');
    showBrowserNotification('LifeOS Test Notification', 'Desktop notification delivery is active!');
    await refreshNotifications();
    pushToast({
      title: 'Test Sent',
      body: res.delivered_push ? 'In-app, Desktop, and Web Push dispatched.' : 'In-app and Desktop notification dispatched.',
      type: 'success',
    });
  };

  const handleRunTick = async () => {
    const res = await api.post<{ triggered_count: number }>('/reminders/tick');
    await refreshNotifications();
    loadReminders();
    pushToast({
      title: 'Reminder Engine Checked',
      body: `Processed due reminders (${res.triggered_count} triggered).`,
      type: 'info',
    });
  };

  const handleMarkAllRead = async () => {
    await api.post('/notifications/read-all');
    await refreshNotifications();
  };

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div className="flex-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Notifications & Smart Reminder Engine</h2>
          <div className="muted">Configure desktop/mobile Web Push permissions, inspect queued reminders, and view alerts.</div>
        </div>
        <div className="flex-wrap">
          <button className="btn btn-sm" onClick={handleRunTick}>
            <Play size={14} /> Check Due Reminders Now
          </button>
          <button className="btn btn-sm" onClick={handleTestNotification}>
            <Send size={14} /> Send Test Notification
          </button>
          <button className="btn btn-sm btn-primary" onClick={handleMarkAllRead}>
            <CheckCheck size={14} /> Mark All Read
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><BellRing size={16} color="var(--accent-hover)" /> Browser & Push Notification Status</h3>
          <button className="btn btn-sm btn-primary" onClick={handleEnableNotifications}>
            Enable Desktop / Web Push
          </button>
        </div>

        <div className="grid-3" style={{ marginBottom: 10 }}>
          <div style={{ padding: 10, background: 'var(--bg-elevated)', borderRadius: 10 }}>
            <div className="muted">Permission</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{diag.permission}</div>
          </div>
          <div style={{ padding: 10, background: 'var(--bg-elevated)', borderRadius: 10 }}>
            <div className="muted">Service Worker</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{diag.serviceWorkerSupported ? 'Supported' : 'Unsupported'}</div>
          </div>
          <div style={{ padding: 10, background: 'var(--bg-elevated)', borderRadius: 10 }}>
            <div className="muted">Push API & Secure Context</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>
              {diag.pushSupported ? 'Push Ready' : 'No Push'} · {diag.isSecureContext ? 'Secure' : 'Insecure'}
            </div>
          </div>
        </div>

        <div className="muted">{diag.localDevNote}</div>
        {statusMessage && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--success)' }}>{statusMessage}</div>}
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Bell size={16} /> Notification History ({notifications.length})</h3>
          </div>
          {notifications.length === 0 ? (
            <div className="empty-state">No notifications yet.</div>
          ) : (
            <div className="row-stack" style={{ maxHeight: 420, overflowY: 'auto' }}>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={async () => {
                    if (!n.is_read) {
                      await api.post(`/notifications/${n.id}/read`);
                      await refreshNotifications();
                    }
                  }}
                  style={{
                    padding: 11,
                    borderRadius: 10,
                    background: 'var(--bg-elevated)',
                    borderLeft: n.is_read ? '3px solid transparent' : '3px solid var(--accent)',
                    cursor: 'pointer',
                  }}
                >
                  <div className="flex-between">
                    <strong style={{ fontSize: 13.5 }}>{n.title}</strong>
                    <span className="badge badge-low">{n.notification_type}</span>
                  </div>
                  <div className="muted" style={{ marginTop: 3 }}>{n.body}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                    {formatLocalDateTime(n.created_at, tz)} {n.delivered_push ? '· Push sent' : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Scheduler Reminder Queue ({reminders.length})</h3>
          </div>
          {reminders.length === 0 ? (
            <div className="empty-state">No reminders scheduled yet.</div>
          ) : (
            <div className="row-stack" style={{ maxHeight: 420, overflowY: 'auto' }}>
              {reminders.map((r) => (
                <div key={r.id} className="flex-between" style={{ padding: '9px 11px', background: 'var(--bg-elevated)', borderRadius: 10, fontSize: 12.5 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{r.task_title}</div>
                    <div className="muted">
                      {r.reminder_type} · {formatLocalDateTime(r.scheduled_at, tz)}
                      {r.follow_up_interval_minutes ? ` · Follow-up ${r.follow_up_interval_minutes}m` : ''}
                    </div>
                  </div>
                  <div className="flex-wrap" style={{ gap: 6 }}>
                    {r.status === 'pending' && r.task_id && (
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={async () => {
                          await snoozeTask(r.task_id, 30);
                          loadReminders();
                        }}
                      >
                        +30m
                      </button>
                    )}
                    <span className="badge badge-low">{r.status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
