import React, { useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import { TaskRow } from '../components/TaskRow';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';

export const LearningPage: React.FC = () => {
  const { tasks, refreshTasks, pushToast } = useApp();
  const [goalTitle, setGoalTitle] = useState('');
  const [parts, setParts] = useState(3);
  const [mins, setMins] = useState(45);
  const [creating, setCreating] = useState(false);

  const learningTasks = tasks.filter((t) => t.category_slug === 'learning' && t.status !== 'cancelled');
  const completedCount = learningTasks.filter((t) => t.status === 'completed').length;
  const pct = learningTasks.length > 0 ? Math.round((completedCount / learningTasks.length) * 100) : 0;

  const handleBreakdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<{ created_tasks: Array<{ id: string }> }>('/planner/breakdown', {
        goal_title: goalTitle.trim(),
        parts: Number(parts) || 3,
        category_slug: 'learning',
        estimated_minutes_per_part: Number(mins) || 45,
      });
      setGoalTitle('');
      await refreshTasks();
      pushToast({
        title: 'Learning Plan Created',
        body: `Scheduled ${res.created_tasks.length} study sessions into your open time slots.`,
        type: 'success',
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div className="flex-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Learning & Education</h2>
          <div className="muted">Break down topics, schedule coding practice, track chapters, and revise on time.</div>
        </div>
        <div className="badge badge-medium">{completedCount}/{learningTasks.length} completed ({pct}%)</div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><Sparkles size={16} color="var(--accent-hover)" /> Smart Study Goal Breakdown</h3>
        </div>
        <form onSubmit={handleBreakdown} className="grid-4" style={{ alignItems: 'end' }}>
          <div style={{ gridColumn: 'span 2' }}>
            <label className="field-label">Learning Goal (e.g., Python Asyncio & Decorators)</label>
            <input
              className="input"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="e.g., Three Python topics this week"
              required
            />
          </div>
          <div>
            <label className="field-label">Sessions & Minutes</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="number" className="input" min={2} max={10} value={parts} onChange={(e) => setParts(Number(e.target.value))} />
              <input type="number" className="input" min={15} max={180} value={mins} onChange={(e) => setMins(Number(e.target.value))} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? 'Scheduling...' : 'Break Into Tasks'}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><BookOpen size={16} /> Learning Queue</h3>
        </div>
        <div className="progress-track" style={{ marginBottom: 14 }}>
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
        {learningTasks.length === 0 ? (
          <div className="empty-state">No learning tasks yet. Use the Smart Goal Breakdown above or ask the AI Assistant.</div>
        ) : (
          <div className="row-stack">
            {learningTasks.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
