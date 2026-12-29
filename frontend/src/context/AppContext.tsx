import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { registerServiceWorker, showBrowserNotification } from '../lib/notifications';
import type {
  Category,
  Habit,
  JobApplication,
  NavSection,
  NotificationItem,
  Project,
  Task,
  UserPreference,
} from '../types';

export interface ToastItem {
  id: string;
  title: string;
  body: string;
  taskId?: string | null;
  type?: 'info' | 'reminder' | 'error' | 'success';
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
}

interface AppContextValue {
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  authEnabled: boolean;
  authRequired: boolean;
  currentUser: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName: string) => Promise<void>;
  logout: () => void;
  tasks: Task[];
  categories: Category[];
  habits: Habit[];
  projects: Project[];
  jobs: JobApplication[];
  notifications: NotificationItem[];
  preferences: UserPreference | null;
  loading: boolean;
  toasts: ToastItem[];
  pushToast: (t: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
  refreshAll: () => Promise<void>;
  refreshTasks: () => Promise<void>;
  refreshHabits: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  refreshJobs: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  completeTask: (taskId: string) => Promise<void>;
  snoozeTask: (taskId: string, minutes: number) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  updatePreferences: (patch: Partial<UserPreference>) => Promise<void>;
  quickAddOpen: boolean;
  setQuickAddOpen: (open: boolean) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  selectedTask: Task | null;
  setSelectedTask: (task: Task | null) => void;
  focusTask: Task | null;
  focusSecondsLeft: number;
  focusRunning: boolean;
  startFocus: (task: Task, minutes?: number) => void;
  toggleFocusPause: () => void;
  stopFocus: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [jobs, setJobs] = useState<JobApplication[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [preferences, setPreferences] = useState<UserPreference | null>(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [focusTask, setFocusTask] = useState<Task | null>(null);
  const [focusSecondsLeft, setFocusSecondsLeft] = useState(0);
  const [focusRunning, setFocusRunning] = useState(false);

  const pushToast = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...t, id }, ...prev].slice(0, 5));
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 9000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const refreshTasks = useCallback(async () => {
    const data = await api.get<Task[]>('/tasks');
    setTasks(data);
  }, []);

  const refreshHabits = useCallback(async () => {
    const data = await api.get<Habit[]>('/habits');
    setHabits(data);
  }, []);

  const refreshProjects = useCallback(async () => {
    const data = await api.get<Project[]>('/projects');
    setProjects(data);
  }, []);

  const refreshJobs = useCallback(async () => {
    const data = await api.get<JobApplication[]>('/career/jobs');
    setJobs(data);
  }, []);

  const refreshNotifications = useCallback(async () => {
    const data = await api.get<NotificationItem[]>('/notifications');
    setNotifications(data);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    const [cats, tks, hbs, projs, jbs, notifs, prefs] = await Promise.all([
      api.get<Category[]>('/categories'),
      api.get<Task[]>('/tasks'),
      api.get<Habit[]>('/habits'),
      api.get<Project[]>('/projects'),
      api.get<JobApplication[]>('/career/jobs'),
      api.get<NotificationItem[]>('/notifications'),
      api.get<UserPreference>('/settings/preferences'),
    ]);
    setCategories(cats);
    setTasks(tks);
    setHabits(hbs);
    setProjects(projs);
    setJobs(jbs);
    setNotifications(notifs);
    setPreferences(prefs);
    const chosenTheme = (localStorage.getItem('lifeos_theme_v3') as 'light' | 'dark' | null) || 'light';
    document.documentElement.setAttribute('data-theme', chosenTheme);
    if (chosenTheme !== prefs.theme) {
      setPreferences({ ...prefs, theme: chosenTheme });
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const authStatus = await api.get<{ auth_enabled: boolean; mode: string }>('/auth/status');
      setAuthEnabled(authStatus.auth_enabled);

      if (authStatus.auth_enabled) {
        const token = localStorage.getItem('lifeos_token');
        if (!token) {
          setAuthRequired(true);
          setCurrentUser(null);
          return;
        }
        try {
          const me = await api.get<AuthUser>('/auth/me');
          setCurrentUser(me);
          setAuthRequired(false);
        } catch {
          localStorage.removeItem('lifeos_token');
          setCurrentUser(null);
          setAuthRequired(true);
          return;
        }
      } else {
        setAuthRequired(false);
        try {
          const me = await api.get<AuthUser>('/auth/me');
          setCurrentUser(me);
        } catch {
          // ignore
        }
      }

      await loadWorkspaceData();
    } catch (err) {
      pushToast({
        title: 'Connection Notice',
        body: err instanceof Error ? err.message : 'Unable to connect to backend API.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [loadWorkspaceData, pushToast]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.post<{ access_token: string; user: AuthUser }>('/auth/login', { email, password });
      localStorage.setItem('lifeos_token', res.access_token);
      setCurrentUser(res.user);
      setAuthRequired(false);
      await loadWorkspaceData();
    },
    [loadWorkspaceData]
  );

  const register = useCallback(
    async (email: string, password: string, fullName: string) => {
      const res = await api.post<{ access_token: string; user: AuthUser }>('/auth/register', {
        email,
        password,
        full_name: fullName,
      });
      localStorage.setItem('lifeos_token', res.access_token);
      setCurrentUser(res.user);
      setAuthRequired(false);
      await loadWorkspaceData();
    },
    [loadWorkspaceData]
  );

  const logout = useCallback(() => {
    localStorage.removeItem('lifeos_token');
    setCurrentUser(null);
    if (authEnabled) {
      setAuthRequired(true);
    }
    setTasks([]);
    setHabits([]);
    setProjects([]);
    setJobs([]);
    setNotifications([]);
  }, [authEnabled]);

  useEffect(() => {
    refreshAll();
    registerServiceWorker();
  }, [refreshAll]);

  useEffect(() => {
    const onUnauthorized = () => {
      localStorage.removeItem('lifeos_token');
      setCurrentUser(null);
      if (authEnabled) {
        setAuthRequired(true);
      }
    };
    window.addEventListener('lifeos:unauthorized', onUnauthorized);
    return () => window.removeEventListener('lifeos:unauthorized', onUnauthorized);
  }, [authEnabled]);

  // Automatic background refresh on tab focus and every 60s so overdue & reminders stay current
  useEffect(() => {
    if (authRequired) return;
    const syncNow = () => {
      if (document.visibilityState === 'visible') {
        refreshTasks().catch(() => {});
        refreshNotifications().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', syncNow);
    const interval = window.setInterval(syncNow, 60000);
    return () => {
      document.removeEventListener('visibilitychange', syncNow);
      window.clearInterval(interval);
    };
  }, [authRequired, refreshNotifications, refreshTasks]);

  // Live SSE stream for instant reminder & report notifications
  useEffect(() => {
    if (authRequired || loading) return;
    const token = localStorage.getItem('lifeos_token');
    const streamUrl = token
      ? `/api/notifications/stream?token=${encodeURIComponent(token)}`
      : '/api/notifications/stream';
    const es = new EventSource(streamUrl);
    es.addEventListener('notification', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          id: string;
          title: string;
          body: string;
          task_id?: string | null;
        };
        pushToast({
          title: data.title,
          body: data.body,
          taskId: data.task_id,
          type: 'reminder',
        });
        if (preferences?.desktop_notifications_enabled !== false) {
          showBrowserNotification(data.title, data.body);
        }
        refreshNotifications();
        refreshTasks();
      } catch {
        // ignore malformed event
      }
    });
    return () => {
      es.close();
    };
  }, [authRequired, loading, preferences?.desktop_notifications_enabled, pushToast, refreshNotifications, refreshTasks]);

  const completeTask = useCallback(
    async (taskId: string) => {
      await api.post(`/tasks/${taskId}/complete`);
      await Promise.all([refreshTasks(), refreshProjects()]);
      pushToast({ title: 'Task Completed', body: 'All future reminders for this task were stopped.', type: 'success' });
    },
    [pushToast, refreshProjects, refreshTasks]
  );

  const snoozeTask = useCallback(
    async (taskId: string, minutes: number) => {
      await api.post(`/tasks/${taskId}/snooze`, { minutes });
      await refreshTasks();
      pushToast({ title: 'Task Snoozed', body: `Reminder snoozed for ${minutes} minutes.`, type: 'info' });
    },
    [pushToast, refreshTasks]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      await api.delete(`/tasks/${taskId}`);
      await Promise.all([refreshTasks(), refreshProjects()]);
    },
    [refreshProjects, refreshTasks]
  );

  const updatePreferences = useCallback(async (patch: Partial<UserPreference>) => {
    if (patch.theme) {
      localStorage.setItem('lifeos_theme_v3', patch.theme);
    }
    const updated = await api.patch<UserPreference>('/settings/preferences', patch);
    setPreferences(updated);
    document.documentElement.setAttribute('data-theme', patch.theme || updated.theme || 'light');
  }, []);

  const startFocus = useCallback((task: Task, minutes?: number) => {
    const mins = minutes ?? Math.min(60, Math.max(15, task.estimated_minutes || 25));
    setFocusTask(task);
    setFocusSecondsLeft(mins * 60);
    setFocusRunning(true);
    pushToast({ title: 'Focus Session Started', body: `${mins}m deep work on "${task.title}"`, type: 'info' });
  }, [pushToast]);

  const toggleFocusPause = useCallback(() => {
    setFocusRunning((r) => !r);
  }, []);

  const stopFocus = useCallback(() => {
    setFocusRunning(false);
    setFocusTask(null);
    setFocusSecondsLeft(0);
  }, []);

  useEffect(() => {
    if (!focusRunning || focusSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setFocusSecondsLeft((prev) => {
        if (prev <= 1) {
          setFocusRunning(false);
          if (focusTask) {
            showBrowserNotification('Focus Session Complete', `Finished focus block for "${focusTask.title}".`);
            pushToast({
              title: 'Focus Block Complete!',
              body: `Finished focus session for "${focusTask.title}". Ready to mark it done?`,
              taskId: focusTask.id,
              type: 'success',
            });
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [focusRunning, focusSecondsLeft, focusTask, pushToast]);

  return (
    <AppContext.Provider
      value={{
        activeNav,
        setActiveNav,
        authEnabled,
        authRequired,
        currentUser,
        login,
        register,
        logout,
        tasks,
        categories,
        habits,
        projects,
        jobs,
        notifications,
        preferences,
        loading,
        toasts,
        pushToast,
        dismissToast,
        refreshAll,
        refreshTasks,
        refreshHabits,
        refreshProjects,
        refreshJobs,
        refreshNotifications,
        completeTask,
        snoozeTask,
        deleteTask,
        updatePreferences,
        quickAddOpen,
        setQuickAddOpen,
        commandPaletteOpen,
        setCommandPaletteOpen,
        selectedTask,
        setSelectedTask,
        focusTask,
        focusSecondsLeft,
        focusRunning,
        startFocus,
        toggleFocusPause,
        stopFocus,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
