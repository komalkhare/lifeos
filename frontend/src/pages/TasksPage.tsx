import React, { useMemo, useState } from 'react';
import { Plus, Search, Wand2 } from 'lucide-react';
import { TaskRow } from '../components/TaskRow';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { previewNaturalCommand } from '../lib/nlpPreview';
import { isOverdue } from '../lib/time';
import type { AiChatResponse } from '../types';

export const TasksPage: React.FC = () => {
  const { tasks, categories, setQuickAddOpen, refreshTasks, setActiveNav, pushToast } = useApp();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [prioFilter, setPrioFilter] = useState('all');
  const [quickNl, setQuickNl] = useState('');
  const [nlBusy, setNlBusy] = useState(false);
  const nlPreview = useMemo(() => previewNaturalCommand(quickNl), [quickNl]);

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      if (catFilter !== 'all' && t.category_slug !== catFilter) return false;
      if (prioFilter !== 'all' && t.priority !== prioFilter) return false;
      if (statusFilter === 'active' && (t.status === 'completed' || t.status === 'cancelled')) return false;
      if (statusFilter === 'completed' && t.status !== 'completed') return false;
      if (statusFilter === 'overdue' && !isOverdue(t.due_at, t.status)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!t.title.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, catFilter, statusFilter, prioFilter, search]);

  const handleSmartAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickNl.trim() || nlBusy) return;
    setNlBusy(true);
    try {
      const res = await api.post<AiChatResponse>('/ai/chat', {
        message: quickNl.trim(),
        session_id: 'default',
      });
      setQuickNl('');
      if (res.created_tasks.length > 0 || res.updated_tasks.length > 0) {
        await refreshTasks();
      }
      pushToast({
        title: res.needs_clarification ? 'Clarification Needed' : 'Task Scheduled',
        body: res.reply.replace(/\*\*/g, ''),
        type: res.needs_clarification ? 'info' : 'success',
      });
      if (res.needs_clarification || res.needs_confirmation) {
        setActiveNav('assistant');
      }
    } catch (err) {
      pushToast({
        title: 'Smart Add Failed',
        body: err instanceof Error ? err.message : 'Unable to process command',
        type: 'error',
      });
    } finally {
      setNlBusy(false);
    }
  };

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div className="flex-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>My Tasks</h2>
          <div className="muted">{filtered.length} task(s) matching filters</div>
        </div>
        <button className="btn btn-primary" onClick={() => setQuickAddOpen(true)}>
          <Plus size={15} /> Detailed Task
        </button>
      </div>

      {/* Instant Natural Language Bar */}
      <div className="card" style={{ padding: 12 }}>
        <form onSubmit={handleSmartAdd} style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            value={quickNl}
            onChange={(e) => setQuickNl(e.target.value)}
            placeholder='Quick natural add: "Review pull request today at 4 PM" or "Exercise every morning at 7 AM"...'
          />
          <button type="submit" className="btn btn-primary" disabled={nlBusy || !quickNl.trim()}>
            <Wand2 size={15} />
            <span>{nlBusy ? '...' : 'Smart Add'}</span>
          </button>
        </form>
        {nlPreview && (
          <div className="nlp-preview-strip">
            <span>Auto-detected:</span>
            <span className="badge badge-medium">{nlPreview.category}</span>
            <span className="badge badge-low">{nlPreview.priority}</span>
            <span className="badge badge-low">{nlPreview.recurrence}</span>
            {nlPreview.followUp && <span className="badge badge-high">{nlPreview.followUp}</span>}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: 14 }}>
        <div className="grid-4">
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 11, top: 11, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="active">Active (Pending & In Progress)</option>
            <option value="overdue">Overdue Only</option>
            <option value="completed">Completed</option>
            <option value="all">All Statuses</option>
          </select>

          <select className="select" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>{c.name}</option>
            ))}
          </select>

          <select className="select" value={prioFilter} onChange={(e) => setPrioFilter(e.target.value)}>
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>

      <div className="card">
        {filtered.length === 0 ? (
          <div className="empty-state">No tasks match your current filters.</div>
        ) : (
          <div className="row-stack">
            {filtered.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
