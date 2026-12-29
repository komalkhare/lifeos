import React, { useEffect, useState } from 'react';
import { Download, Plug, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatLocalDateTime } from '../lib/time';
import type { IntegrationItem, UserPreference } from '../types';

export const SettingsPage: React.FC = () => {
  const { preferences, updatePreferences, refreshAll, pushToast } = useApp();
  const [form, setForm] = useState<Partial<UserPreference>>({});
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; action: string; entity_type: string; created_at: string }>>([]);
  const [ollamaInfo, setOllamaInfo] = useState<{ available: boolean; base_url: string; models: string[] } | null>(null);
  const [lastExportAt, setLastExportAt] = useState<string | null>(() => localStorage.getItem('lifeos_last_export_at'));

  useEffect(() => {
    if (preferences) setForm(preferences);
  }, [preferences]);

  const loadMeta = () => {
    api.get<IntegrationItem[]>('/integrations').then(setIntegrations).catch(() => {});
    api.get<typeof auditLogs>('/settings/audit-logs?limit=25').then(setAuditLogs).catch(() => {});
    api.get<{ available: boolean; base_url: string; models: string[] }>('/settings/ollama-status').then(setOllamaInfo).catch(() => {});
  };

  useEffect(() => {
    loadMeta();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updatePreferences(form);
    pushToast({ title: 'Settings Saved', body: 'Your preferences and quiet hours were updated.', type: 'success' });
    loadMeta();
  };

  const handleExport = async () => {
    try {
      await api.download('/settings/export', 'my-life-os-export.json');
      const nowIso = new Date().toISOString();
      localStorage.setItem('lifeos_last_export_at', nowIso);
      setLastExportAt(nowIso);
      pushToast({ title: 'Backup Downloaded', body: 'Exported my-life-os-export.json.', type: 'success' });
    } catch (err) {
      pushToast({ title: 'Export Failed', body: err instanceof Error ? err.message : 'Unable to export backup', type: 'error' });
    }
  };

  const handleWipeData = async () => {
    if (!window.confirm('Delete ALL your tasks, habits, projects, job applications, and notifications? This cannot be undone.')) {
      return;
    }
    await api.delete('/settings/data');
    await refreshAll();
    loadMeta();
    pushToast({ title: 'Data Deleted', body: 'All personal task and habit data was wiped.', type: 'info' });
  };

  const handleDisconnect = async (provider: string) => {
    await api.post(`/integrations/${provider}/disconnect`);
    loadMeta();
    pushToast({ title: 'Integration Disconnected', body: `${provider} disconnected and config cleared.`, type: 'info' });
  };

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Settings, Privacy & Integrations</h2>
        <div className="muted">Configure timezone, quiet hours, AI provider, connected modules, data export, and audit logs.</div>
      </div>

      <form onSubmit={handleSave} className="card row-stack">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <h3 className="card-title">General, Quiet Hours & Reports</h3>
          <button type="submit" className="btn btn-primary btn-sm">Save Preferences</button>
        </div>

        <div className="grid-3">
          <div>
            <label className="field-label">Timezone</label>
            <input className="input" value={form.timezone || 'Asia/Kolkata'} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Theme</label>
            <select className="select" value={form.theme || 'dark'} onChange={(e) => setForm({ ...form, theme: e.target.value as 'dark' | 'light' })}>
              <option value="dark">Dark Mode</option>
              <option value="light">Light Mode</option>
            </select>
          </div>
          <div>
            <label className="field-label">Default Follow-up Interval</label>
            <select className="select" value={form.default_follow_up_minutes || 30} onChange={(e) => setForm({ ...form, default_follow_up_minutes: Number(e.target.value) })}>
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={60}>60 minutes</option>
              <option value={120}>120 minutes</option>
            </select>
          </div>
        </div>

        <div className="grid-4">
          <div>
            <label className="field-label">Quiet Hours Start</label>
            <input type="time" className="input" value={form.quiet_hours_start || '23:00'} onChange={(e) => setForm({ ...form, quiet_hours_start: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Quiet Hours End</label>
            <input type="time" className="input" value={form.quiet_hours_end || '07:00'} onChange={(e) => setForm({ ...form, quiet_hours_end: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Morning Report Time</label>
            <input type="time" className="input" value={form.morning_report_time || '08:00'} onChange={(e) => setForm({ ...form, morning_report_time: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Evening Report Time</label>
            <input type="time" className="input" value={form.evening_report_time || '21:00'} onChange={(e) => setForm({ ...form, evening_report_time: e.target.value })} />
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>AI Provider & Privacy</div>
          <div className="grid-3">
            <div>
              <label className="field-label">AI Provider</label>
              <select
                className="select"
                value={form.ai_provider || 'rule_based'}
                onChange={(e) => setForm({ ...form, ai_provider: e.target.value as UserPreference['ai_provider'] })}
              >
                <option value="rule_based">Built-in Rule-Based Engine (Free, Offline, Private)</option>
                <option value="ollama">Local Ollama Model (Free, Private)</option>
                <option value="openai_compatible">External OpenAI-Compatible API</option>
              </select>
            </div>
            <div>
              <label className="field-label">Model Name (for Ollama / External)</label>
              <input className="input" value={form.ai_model || 'llama3.2'} onChange={(e) => setForm({ ...form, ai_model: e.target.value })} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', paddingTop: 20 }}>
              <label style={{ display: 'flex', gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={Boolean(form.external_ai_consent)}
                  onChange={(e) => setForm({ ...form, external_ai_consent: e.target.checked })}
                />
                I consent to sending task text when using an external AI provider
              </label>
            </div>
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            Ollama status ({ollamaInfo?.base_url || 'http://127.0.0.1:11434'}):{' '}
            {ollamaInfo?.available ? `Online (models: ${ollamaInfo.models.join(', ') || 'none pulled'})` : 'Not running locally — rule-based fallback remains active.'}
          </div>
        </div>
      </form>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><Plug size={16} /> Future Automation & Integration Modules</h3>
          <button className="btn btn-sm" onClick={loadMeta}><RefreshCw size={13} /> Refresh</button>
        </div>
        <div className="grid-2">
          {integrations.map((integ) => (
            <div key={integ.id} className="task-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{integ.display_name}</div>
                <div className="muted">{integ.capabilities?.description}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                  Mode: {integ.capabilities?.mode} · Status: <strong>{integ.status}</strong>
                </div>
              </div>
              <button className="btn btn-sm" onClick={() => handleDisconnect(integ.provider)}>
                Disconnect
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Shield size={16} /> Data Control & Privacy</h3>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>
            Export a full JSON backup of your tasks, habits, projects, side-business data, and job applications, or permanently delete your workspace data.
          </p>
          <div style={{ marginBottom: 10 }}>
            <span className="badge badge-low">
              Last backup: {lastExportAt ? formatLocalDateTime(lastExportAt, preferences?.timezone || 'Asia/Kolkata') : 'Not exported yet'}
            </span>
          </div>
          <div className="flex-wrap">
            <button className="btn" onClick={handleExport}>
              <Download size={14} /> Export JSON Backup
            </button>
            <button className="btn" onClick={async () => { await api.post('/settings/seed-demo'); await refreshAll(); }}>
              Load Sample Starter Routine
            </button>
            <button className="btn btn-danger" onClick={handleWipeData}>
              <Trash2 size={14} /> Delete All Data
            </button>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Security & Activity Audit Log</h3>
          </div>
          <div className="row-stack" style={{ maxHeight: 200, overflowY: 'auto', gap: 6 }}>
            {auditLogs.length === 0 ? (
              <div className="muted">No audit events recorded yet.</div>
            ) : (
              auditLogs.map((l) => (
                <div key={l.id} className="flex-between" style={{ fontSize: 12, padding: '6px 8px', background: 'var(--bg-elevated)', borderRadius: 8 }}>
                  <span><strong>{l.action}</strong> ({l.entity_type})</span>
                  <span className="muted">{formatLocalDateTime(l.created_at, preferences?.timezone || 'Asia/Kolkata')}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
