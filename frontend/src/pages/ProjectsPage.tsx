import React, { useState } from 'react';
import { Check, FolderKanban, Plus, Trash2 } from 'lucide-react';
import { TaskRow } from '../components/TaskRow';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatLocalDateTime } from '../lib/time';
import type { Priority } from '../types';

export const ProjectsPage: React.FC = () => {
  const { projects, tasks, preferences, refreshProjects, refreshTasks, pushToast } = useApp();
  const tz = preferences?.timezone || 'Asia/Kolkata';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [deadlineLocal, setDeadlineLocal] = useState('');

  const [milestoneInputs, setMilestoneInputs] = useState<Record<string, string>>({});
  const [taskInputs, setTaskInputs] = useState<Record<string, string>>({});

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await api.post('/projects', {
        title: title.trim(),
        description: description.trim(),
        priority,
        deadline_at: deadlineLocal ? `${deadlineLocal}:00` : null,
      });
      setTitle('');
      setDescription('');
      setDeadlineLocal('');
      await refreshProjects();
      pushToast({ title: 'Project Created', body: 'You can now add milestones and project tasks.', type: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', body: err instanceof Error ? err.message : 'Could not create project', type: 'error' });
    }
  };

  const handleAddMilestone = async (projectId: string) => {
    const mTitle = (milestoneInputs[projectId] || '').trim();
    if (!mTitle) return;
    await api.post(`/projects/${projectId}/milestones`, { title: mTitle });
    setMilestoneInputs((prev) => ({ ...prev, [projectId]: '' }));
    await refreshProjects();
  };

  const handleToggleMilestone = async (milestoneId: string, currentStatus: string) => {
    const next = currentStatus === 'completed' ? 'pending' : 'completed';
    await api.patch(`/projects/milestones/${milestoneId}`, { status: next });
    await refreshProjects();
  };

  const handleAddProjectTask = async (projectId: string) => {
    const tTitle = (taskInputs[projectId] || '').trim();
    if (!tTitle) return;
    await api.post('/tasks', {
      title: tTitle,
      category_slug: 'projects',
      project_id: projectId,
      priority: 'medium',
      reminder_enabled: false,
    });
    setTaskInputs((prev) => ({ ...prev, [projectId]: '' }));
    await Promise.all([refreshTasks(), refreshProjects()]);
  };

  const handleDeleteProject = async (projectId: string) => {
    await api.delete(`/projects/${projectId}`);
    await refreshProjects();
  };

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Projects & Milestones</h2>
        <div className="muted">Break projects into milestones and tasks, track completion percentage, and catch delayed items.</div>
      </div>

      <div className="card">
        <form onSubmit={handleCreateProject} className="grid-4" style={{ alignItems: 'end' }}>
          <div>
            <label className="field-label">Project Title *</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Personal Portfolio v2" required />
          </div>
          <div>
            <label className="field-label">Description</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short scope" />
          </div>
          <div>
            <label className="field-label">Priority & Deadline</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <select className="select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <input type="datetime-local" className="input" value={deadlineLocal} onChange={(e) => setDeadlineLocal(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">
            <Plus size={15} /> Create Project
          </button>
        </form>
      </div>

      {projects.length === 0 ? (
        <div className="card">
          <div className="empty-state">No projects created yet. Create one above to track milestones and completion %.</div>
        </div>
      ) : (
        <div className="row-stack" style={{ gap: 16 }}>
          {projects.map((p) => {
            const projTasks = tasks.filter((t) => t.project_id === p.id && t.status !== 'cancelled');
            return (
              <div key={p.id} className="card">
                <div className="flex-between" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FolderKanban size={18} color={p.color} />
                      <span>{p.title}</span>
                      <span className={`badge badge-${p.priority}`}>{p.priority}</span>
                      {p.delayed_tasks > 0 && (
                        <span className="badge badge-overdue">{p.delayed_tasks} delayed</span>
                      )}
                    </div>
                    {p.description && <div className="muted" style={{ marginTop: 4 }}>{p.description}</div>}
                    {p.deadline_at && <div className="muted">Deadline: {formatLocalDateTime(p.deadline_at, tz)}</div>}
                  </div>

                  <div className="flex-wrap">
                    <span style={{ fontWeight: 700, fontSize: 18 }}>{p.completion_percent}%</span>
                    <button className="btn btn-sm btn-danger" onClick={() => handleDeleteProject(p.id)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div className="progress-track" style={{ marginBottom: 14 }}>
                  <div className="progress-fill" style={{ width: `${p.completion_percent}%` }} />
                </div>

                <div className="grid-2">
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Milestones ({p.milestones.length})</div>
                    <div className="row-stack" style={{ gap: 6, marginBottom: 10 }}>
                      {p.milestones.map((m) => (
                        <div key={m.id} className="flex-between" style={{ padding: '7px 10px', background: 'var(--bg-elevated)', borderRadius: 8 }}>
                          <span style={{ textDecoration: m.status === 'completed' ? 'line-through' : 'none', fontSize: 13 }}>
                            {m.title}
                          </span>
                          <button
                            className={`btn btn-sm ${m.status === 'completed' ? 'btn-success' : ''}`}
                            onClick={() => handleToggleMilestone(m.id, m.status)}
                          >
                            <Check size={12} /> {m.status === 'completed' ? 'Done' : 'Complete'}
                          </button>
                        </div>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input"
                        placeholder="Add milestone..."
                        value={milestoneInputs[p.id] || ''}
                        onChange={(e) => setMilestoneInputs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      />
                      <button className="btn btn-sm" onClick={() => handleAddMilestone(p.id)}>Add</button>
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                      Project Tasks ({p.completed_tasks}/{p.total_tasks})
                    </div>
                    <div className="row-stack" style={{ gap: 8, marginBottom: 10 }}>
                      {projTasks.map((t) => (
                        <TaskRow key={t.id} task={t} compact />
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input"
                        placeholder="Add project task..."
                        value={taskInputs[p.id] || ''}
                        onChange={(e) => setTaskInputs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      />
                      <button className="btn btn-sm" onClick={() => handleAddProjectTask(p.id)}>Add</button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
