import React, { useState } from 'react';
import { ExternalLink, Plus, Target, Trash2 } from 'lucide-react';
import { TaskRow } from '../components/TaskRow';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatLocalDateTime } from '../lib/time';

export const CareerPage: React.FC = () => {
  const { jobs, tasks, preferences, refreshJobs, refreshTasks, pushToast } = useApp();
  const tz = preferences?.timezone || 'Asia/Kolkata';

  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [portal, setPortal] = useState('LinkedIn');
  const [jobUrl, setJobUrl] = useState('');
  const [status, setStatus] = useState<'saved' | 'applied' | 'interview' | 'offer' | 'rejected'>('applied');
  const [followUpLocal, setFollowUpLocal] = useState('');
  const [interviewLocal, setInterviewLocal] = useState('');

  const careerTasks = tasks.filter((t) => t.category_slug === 'career' && t.status !== 'cancelled');

  const handleAddJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() || !role.trim()) return;
    try {
      await api.post('/career/jobs', {
        company: company.trim(),
        role: role.trim(),
        portal: portal.trim(),
        job_url: jobUrl.trim(),
        status,
        follow_up_at: followUpLocal ? `${followUpLocal}:00` : null,
        interview_at: interviewLocal ? `${interviewLocal}:00` : null,
      });
      setCompany('');
      setRole('');
      setJobUrl('');
      setFollowUpLocal('');
      setInterviewLocal('');
      await Promise.all([refreshJobs(), refreshTasks()]);
      pushToast({ title: 'Application Tracked', body: 'Saved job application and scheduled any interview/follow-up reminders.', type: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', body: err instanceof Error ? err.message : 'Could not save application', type: 'error' });
    }
  };

  const handleStatusChange = async (id: string, nextStatus: string) => {
    await api.patch(`/career/jobs/${id}`, { status: nextStatus });
    await refreshJobs();
  };

  const handleDeleteJob = async (id: string) => {
    await api.delete(`/career/jobs/${id}`);
    await refreshJobs();
  };

  return (
    <div className="row-stack" style={{ gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Career & Job Applications</h2>
        <div className="muted">Track vacancies, applications, recruiter follow-ups, resume prep, and interview dates.</div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><Plus size={16} /> Add Job Application</h3>
        </div>
        <form onSubmit={handleAddJob} className="row-stack">
          <div className="grid-4">
            <input className="input" placeholder="Company *" value={company} onChange={(e) => setCompany(e.target.value)} required />
            <input className="input" placeholder="Role / Position *" value={role} onChange={(e) => setRole(e.target.value)} required />
            <input className="input" placeholder="Portal (e.g., LinkedIn)" value={portal} onChange={(e) => setPortal(e.target.value)} />
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="saved">Saved</option>
              <option value="applied">Applied</option>
              <option value="interview">Interview</option>
              <option value="offer">Offer</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div className="grid-3">
            <div>
              <label className="field-label">Job Posting URL</label>
              <input className="input" placeholder="https://..." value={jobUrl} onChange={(e) => setJobUrl(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Follow-up Reminder</label>
              <input type="datetime-local" className="input" value={followUpLocal} onChange={(e) => setFollowUpLocal(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Interview Date & Time</label>
              <input type="datetime-local" className="input" value={interviewLocal} onChange={(e) => setInterviewLocal(e.target.value)} />
            </div>
          </div>

          <div>
            <button type="submit" className="btn btn-primary">Save Application</button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title"><Target size={16} /> Applications Pipeline ({jobs.length})</h3>
        </div>
        {jobs.length === 0 ? (
          <div className="empty-state">No job applications tracked yet.</div>
        ) : (
          <div className="row-stack">
            {jobs.map((j) => (
              <div key={j.id} className="task-row">
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{j.role} — {j.company}</div>
                  <div className="task-meta">
                    <span className="badge badge-medium">{j.portal}</span>
                    {j.interview_at && <span>Interview: {formatLocalDateTime(j.interview_at, tz)}</span>}
                    {j.follow_up_at && <span>Follow-up: {formatLocalDateTime(j.follow_up_at, tz)}</span>}
                    {j.job_url && (
                      <a href={j.job_url} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <ExternalLink size={12} /> Listing
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex-wrap">
                  <select className="select" style={{ width: 125, padding: '5px 8px' }} value={j.status} onChange={(e) => handleStatusChange(j.id, e.target.value)}>
                    <option value="saved">Saved</option>
                    <option value="applied">Applied</option>
                    <option value="interview">Interview</option>
                    <option value="offer">Offer</option>
                    <option value="rejected">Rejected</option>
                  </select>
                  <button className="btn btn-sm btn-danger" onClick={() => handleDeleteJob(j.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Career & Interview Prep Tasks ({careerTasks.length})</h3>
        </div>
        {careerTasks.length === 0 ? (
          <div className="muted">No career prep tasks yet (resume updates, mock interviews, technical prep).</div>
        ) : (
          <div className="row-stack">
            {careerTasks.map((t) => <TaskRow key={t.id} task={t} />)}
          </div>
        )}
      </div>
    </div>
  );
};
