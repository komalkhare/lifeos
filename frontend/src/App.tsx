import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { Layout } from './components/Layout';
import { QuickAddModal } from './components/QuickAddModal';
import { TaskDetailModal } from './components/TaskDetailModal';
import { ToastContainer } from './components/ToastContainer';
import { AppProvider, useApp } from './context/AppContext';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import type { NavSection } from './types';

const AssistantPage = lazy(() => import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage })));
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const CalendarPage = lazy(() => import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const HabitsPage = lazy(() => import('./pages/HabitsPage').then((m) => ({ default: m.HabitsPage })));
const LearningPage = lazy(() => import('./pages/LearningPage').then((m) => ({ default: m.LearningPage })));
const OfficePage = lazy(() => import('./pages/OfficePage').then((m) => ({ default: m.OfficePage })));
const CareerPage = lazy(() => import('./pages/CareerPage').then((m) => ({ default: m.CareerPage })));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const SideBusinessPage = lazy(() => import('./pages/SideBusinessPage').then((m) => ({ default: m.SideBusinessPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const VALID_NAVS = new Set<NavSection>([
  'dashboard',
  'assistant',
  'tasks',
  'calendar',
  'habits',
  'learning',
  'office',
  'career',
  'projects',
  'side_business',
  'notifications',
  'reports',
  'settings',
]);

const MainRouter: React.FC = () => {
  const {
    activeNav,
    setActiveNav,
    loading,
    authRequired,
    tasks,
    setQuickAddOpen,
    setSelectedTask,
    snoozeTask,
  } = useApp();
  const handledUrlRef = useRef(false);

  useEffect(() => {
    if (loading || authRequired || handledUrlRef.current) return;
    handledUrlRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const navParam = params.get('nav') as NavSection | null;
    const quickAddParam = params.get('quickAdd');
    const taskId = params.get('task');
    const action = params.get('action');

    if (navParam && VALID_NAVS.has(navParam)) {
      setActiveNav(navParam);
    }
    if (quickAddParam === '1') {
      setQuickAddOpen(true);
    }
    if (taskId) {
      if (action === 'snooze30') {
        void snoozeTask(taskId, 30);
      } else {
        const match = tasks.find((t) => t.id === taskId);
        if (match) setSelectedTask(match);
      }
    }
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [loading, authRequired, tasks, setActiveNav, setQuickAddOpen, setSelectedTask, snoozeTask]);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: 'var(--text-secondary)' }}>
        Loading LifeOS...
      </div>
    );
  }

  if (authRequired) {
    return <AuthPage />;
  }

  return (
    <Layout>
      <Suspense
        fallback={
          <div className="card" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
            Loading view...
          </div>
        }
      >
        {activeNav === 'dashboard' && <DashboardPage />}
        {activeNav === 'assistant' && <AssistantPage />}
        {activeNav === 'tasks' && <TasksPage />}
        {activeNav === 'calendar' && <CalendarPage />}
        {activeNav === 'habits' && <HabitsPage />}
        {activeNav === 'learning' && <LearningPage />}
        {activeNav === 'office' && <OfficePage />}
        {activeNav === 'career' && <CareerPage />}
        {activeNav === 'projects' && <ProjectsPage />}
        {activeNav === 'side_business' && <SideBusinessPage />}
        {activeNav === 'notifications' && <NotificationsPage />}
        {activeNav === 'reports' && <ReportsPage />}
        {activeNav === 'settings' && <SettingsPage />}
      </Suspense>
      <QuickAddModal />
      <TaskDetailModal />
      <CommandPalette />
      <ToastContainer />
    </Layout>
  );
};

export function App() {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
}

export default App;
