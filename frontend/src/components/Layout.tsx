import React, { useEffect, useState } from 'react';
import {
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
  LogOut,
  Moon,
  Pause,
  Play,
  Plus,
  Repeat,
  Search,
  Settings,
  Smartphone,
  Square,
  Sun,
  Target,
  Timer,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { NavSection } from '../types';

const BOARD_PILLS: Array<{ id: NavSection; label: string; icon: LucideIcon }> = [
  { id: 'dashboard', label: 'Home Board', icon: LayoutDashboard },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'assistant', label: 'AI Studio', icon: Bot },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'habits', label: 'Habits', icon: Repeat },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'side_business', label: 'Extra Money', icon: IndianRupee },
  { id: 'learning', label: 'Learning', icon: BookOpen },
  { id: 'office', label: 'Office', icon: Briefcase },
  { id: 'career', label: 'Career', icon: Target },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'notifications', label: 'Alerts', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeNav,
    setActiveNav,
    authEnabled,
    logout,
    notifications,
    preferences,
    updatePreferences,
    setQuickAddOpen,
    setCommandPaletteOpen,
    focusTask,
    focusSecondsLeft,
    focusRunning,
    toggleFocusPause,
    stopFocus,
    completeTask,
  } = useApp();

  const theme = preferences?.theme || 'light';
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> });
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  return (
    <div className="pin-shell">
      <div className="pin-topbar-wrap">
        {/* Top Search & Action Bar */}
        <header className="pin-topbar">
          <button type="button" className="brand-pill" onClick={() => setActiveNav('dashboard')} title="LifeOS Home Board">
            <div className="brand-icon">L</div>
            <span className="brand-title hide-mobile">LifeOS</span>
          </button>

          <button
            type="button"
            className="pin-search-bar"
            onClick={() => setCommandPaletteOpen(true)}
            title="Search boards, tasks, or type an AI command (Ctrl+K)"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              <Search size={16} />
              <span className="pin-search-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Search tasks, boards, or ask LifeOS...
              </span>
            </span>
            <span className="kbd">Ctrl+K</span>
          </button>

          <div className="pin-header-actions">
            {focusTask && (
              <div className="focus-pill">
                <Timer size={14} />
                <span className="mono-num">{formatTimer(focusSecondsLeft)}</span>
                <button className="btn btn-xs" onClick={toggleFocusPause} title={focusRunning ? 'Pause' : 'Resume'}>
                  {focusRunning ? <Pause size={11} /> : <Play size={11} />}
                </button>
                <button
                  className="btn btn-xs btn-success"
                  onClick={async () => {
                    await completeTask(focusTask.id);
                    stopFocus();
                  }}
                  title="Complete task"
                >
                  <Check size={11} />
                </button>
                <button className="btn btn-xs" onClick={stopFocus} title="Stop timer">
                  <Square size={10} />
                </button>
              </div>
            )}

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => updatePreferences({ theme: theme === 'dark' ? 'light' : 'dark' })}
              title={theme === 'dark' ? 'Switch to Light Paper' : 'Switch to Warm Espresso'}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setActiveNav('notifications')}
              title="Notifications"
              aria-label="Open notifications"
              style={{ position: 'relative' }}
            >
              <Bell size={16} />
              {unreadCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 7,
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: 'var(--accent)',
                  }}
                />
              )}
            </button>

            <button type="button" className="btn btn-primary" onClick={() => setQuickAddOpen(true)}>
              <Plus size={16} />
              <span className="hide-mobile">Create</span>
            </button>

            {installPrompt && (
              <button type="button" className="btn" onClick={handleInstallApp} title="Install LifeOS as an App">
                <Smartphone size={15} />
                <span className="hide-mobile">Install App</span>
              </button>
            )}

            {authEnabled && (
              <button
                type="button"
                className="btn btn-icon"
                onClick={logout}
                title="Sign Out"
                aria-label="Sign Out"
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
        </header>

        {/* Horizontal Pinterest Topic / Board Pills */}
        <nav className="pin-nav-strip" aria-label="LifeOS boards">
          {BOARD_PILLS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`pin-nav-pill ${active ? 'active' : ''}`}
                onClick={() => setActiveNav(item.id)}
              >
                <Icon size={14} />
                <span>{item.label}</span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="nav-badge">{unreadCount}</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <main className="content-wrap">{children}</main>
    </div>
  );
};
