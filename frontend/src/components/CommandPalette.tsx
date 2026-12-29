import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  Calendar,
  Check,
  CheckSquare,
  FileBarChart2,
  FolderKanban,
  IndianRupee,
  LayoutDashboard,
  Plus,
  Repeat,
  Search,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type { AiChatResponse, NavSection } from '../types';

const PAGES: Array<{ id: NavSection; label: string; icon: LucideIcon }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'tasks', label: 'My Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'habits', label: 'Habits', icon: Repeat },
  { id: 'learning', label: 'Learning', icon: BookOpen },
  { id: 'office', label: 'Office', icon: Briefcase },
  { id: 'career', label: 'Career', icon: Target },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'side_business', label: 'Extra Money & Side Business', icon: IndianRupee },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveNav,
    setQuickAddOpen,
    tasks,
    setSelectedTask,
    completeTask,
    refreshTasks,
    refreshProjects,
    pushToast,
  } = useApp();

  const [query, setQuery] = useState('');
  const [runningAi, setRunningAi] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) setQuery('');
  }, [commandPaletteOpen]);

  const matchingPages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PAGES.slice(0, 6);
    return PAGES.filter((p) => p.label.toLowerCase().includes(q));
  }, [query]);

  const matchingTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = tasks.filter((t) => t.status !== 'cancelled' && t.status !== 'completed');
    if (!q) return active.slice(0, 4);
    return active.filter((t) => t.title.toLowerCase().includes(q)).slice(0, 5);
  }, [query, tasks]);

  if (!commandPaletteOpen) return null;

  const handleRunAsAi = async () => {
    const q = query.trim();
    if (!q || runningAi) return;
    setRunningAi(true);
    try {
      const res = await api.post<AiChatResponse>('/ai/chat', { message: q, session_id: 'default' });
      if (res.created_tasks.length > 0 || res.updated_tasks.length > 0) {
        await Promise.all([refreshTasks(), refreshProjects()]);
      }
      pushToast({
        title: res.needs_clarification ? 'Assistant Needs Clarification' : 'Assistant Executed',
        body: res.reply.replace(/\*\*/g, ''),
        type: res.needs_clarification ? 'info' : 'success',
      });
      setCommandPaletteOpen(false);
      if (res.needs_clarification || res.needs_confirmation) {
        setActiveNav('assistant');
      }
    } catch (err) {
      pushToast({ title: 'Command Error', body: err instanceof Error ? err.message : 'Failed', type: 'error' });
    } finally {
      setRunningAi(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={() => setCommandPaletteOpen(false)}>
      <div className="cmd-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
          <Search size={17} color="var(--text-muted)" />
          <input
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: 14.5,
            }}
            placeholder="Search tasks, jump to a page, or type an AI command (e.g. 'Remind me to stretch at 5 PM')..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim().length > 3 && matchingPages.length === 0 && matchingTasks.length === 0) {
                e.preventDefault();
                handleRunAsAi();
              }
            }}
            autoFocus
          />
          <span className="kbd">ESC</span>
        </div>

        <div style={{ padding: 10, maxHeight: '62vh', overflowY: 'auto' }} className="row-stack">
          {query.trim().length > 2 && (
            <button className="cmd-item" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }} onClick={handleRunAsAi} disabled={runningAi}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontWeight: 600 }}>
                <Sparkles size={16} />
                <span>{runningAi ? 'Running AI command...' : `Ask AI Assistant: "${query.trim()}"`}</span>
              </span>
              <ArrowRight size={15} />
            </button>
          )}

          <button
            className="cmd-item"
            onClick={() => {
              setCommandPaletteOpen(false);
              setQuickAddOpen(true);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <Plus size={16} color="var(--success)" />
              <span>Create New Task (Quick Add Modal)</span>
            </span>
            <span className="kbd">Action</span>
          </button>

          {matchingTasks.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', padding: '4px 10px', textTransform: 'uppercase' }}>
                Active Tasks
              </div>
              {matchingTasks.map((t) => (
                <div key={t.id} className="cmd-item" style={{ justifyContent: 'space-between' }}>
                  <span
                    style={{ flex: 1, cursor: 'pointer' }}
                    onClick={() => {
                      setSelectedTask(t);
                      setCommandPaletteOpen(false);
                    }}
                  >
                    {t.title}
                  </span>
                  <button
                    className="btn btn-xs btn-success"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await completeTask(t.id);
                      setCommandPaletteOpen(false);
                    }}
                  >
                    <Check size={12} /> Complete
                  </button>
                </div>
              ))}
            </div>
          )}

          {matchingPages.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', padding: '4px 10px', textTransform: 'uppercase' }}>
                Navigate
              </div>
              {matchingPages.map((p) => {
                const Icon = p.icon;
                return (
                  <button
                    key={p.id}
                    className="cmd-item"
                    onClick={() => {
                      setActiveNav(p.id);
                      setCommandPaletteOpen(false);
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <Icon size={15} />
                      <span>{p.label}</span>
                    </span>
                    <ArrowRight size={14} color="var(--text-muted)" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
