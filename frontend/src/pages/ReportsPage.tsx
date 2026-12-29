import React, { useEffect, useState } from 'react';
import { FileBarChart2, Moon, Sun } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';

interface MorningReport {
  date: string;
  summary_text: string;
  today_schedule: Array<{ id: string; title: string; due_at_local?: string; priority: string }>;
  important_tasks: Array<{ id: string; title: string; due_at_local?: string }>;
  learning_goals: Array<{ id: string; title: string; due_at_local?: string }>;
  office_responsibilities: Array<{ id: string; title: string; due_at_local?: string }>;
  overdue_tasks: Array<{ id: string; title: string; due_at_local?: string }>;
}

interface EveningReport {
  date: string;
  summary_text: string;
  completion_rate: number;
  completed_tasks: Array<{ id: string; title: string }>;
  pending_tasks: Array<{ id: string; title: string }>;
  overdue_tasks: Array<{ id: string; title: string }>;
  missed_habits: Array<{ id: string; title: string }>;
  suggestions_for_tomorrow: string[];
}

interface WeeklyReport {
  days: Array<{ date: string; day: string; completed: number; scheduled: number; habits_completed: number }>;
  total_completed_week: number;
  total_scheduled_week: number;
  by_category: Record<string, { total: number; completed: number; pending: number }>;
}

export const ReportsPage: React.FC = () => {
  const { tasks, habits } = useApp();
  const [morning, setMorning] = useState<MorningReport | null>(null);
  const [evening, setEvening] = useState<EveningReport | null>(null);
  const [weekly, setWeekly] = useState<WeeklyReport | null>(null);

  useEffect(() => {
    api.get<MorningReport>('/reports/morning').then(setMorning).catch(() => {});
    api.get<EveningReport>('/reports/evening').then(setEvening).catch(() => {});
    api.get<WeeklyReport>('/reports/weekly').then(setWeekly).catch(() => {});
  }, [tasks, habits]);

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Daily & Weekly Reports</h2>
        <div className="muted">Morning brief, evening review, habit consistency, and category analytics.</div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Sun size={17} color="#f59e0b" /> Morning Brief ({morning?.date || 'Today'})</h3>
          </div>
          {!morning ? (
            <div className="muted">Loading morning brief...</div>
          ) : (
            <div className="row-stack">
              <div style={{ padding: 12, background: 'var(--bg-elevated)', borderRadius: 10, fontSize: 13.5 }}>
                {morning.summary_text}
              </div>
              <div>
                <strong>Today's Schedule ({morning.today_schedule.length})</strong>
                {morning.today_schedule.length === 0 ? (
                  <div className="muted">No scheduled tasks today.</div>
                ) : (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13 }}>
                    {morning.today_schedule.map((t) => (
                      <li key={t.id}>{t.title} ({t.due_at_local || 'No time'})</li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <strong>Learning & Office Focus</strong>
                <div className="muted">
                  Learning goals: {morning.learning_goals.length} · Office tasks: {morning.office_responsibilities.length} · Overdue: {morning.overdue_tasks.length}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Moon size={17} color="var(--accent-hover)" /> Evening Productivity Report ({evening?.date || 'Today'})</h3>
            {evening && <span className="badge badge-completed">{evening.completion_rate}%</span>}
          </div>
          {!evening ? (
            <div className="muted">Loading evening report...</div>
          ) : (
            <div className="row-stack">
              <div style={{ padding: 12, background: 'var(--bg-elevated)', borderRadius: 10, fontSize: 13.5 }}>
                {evening.summary_text}
              </div>
              <div className="grid-2">
                <div style={{ padding: 10, background: 'var(--bg-elevated)', borderRadius: 10 }}>
                  <div className="muted">Completed</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--success)' }}>{evening.completed_tasks.length}</div>
                </div>
                <div style={{ padding: 10, background: 'var(--bg-elevated)', borderRadius: 10 }}>
                  <div className="muted">Missed Habits</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--warning)' }}>{evening.missed_habits.length}</div>
                </div>
              </div>
              <div>
                <strong>Suggestions for Tomorrow</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13 }}>
                  {evening.suggestions_for_tomorrow.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><FileBarChart2 size={17} /> 7-Day Task & Habit Throughput</h3>
        </div>
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={weekly?.days || []}>
              <XAxis dataKey="day" stroke="#64748b" fontSize={12} />
              <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="scheduled" name="Scheduled Tasks" fill="#b6aca1" radius={[5, 5, 0, 0]} />
              <Bar dataKey="completed" name="Completed Tasks" fill="#e60023" radius={[5, 5, 0, 0]} />
              <Bar dataKey="habits_completed" name="Habits Completed" fill="#3f7d64" radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
