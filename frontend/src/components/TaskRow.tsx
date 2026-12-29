import React from 'react';
import { BellRing, Check, Clock, ExternalLink, Play, Repeat, ShieldAlert, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatLocalDateTime, isOverdue } from '../lib/time';
import type { Task } from '../types';

interface TaskRowProps {
  task: Task;
  compact?: boolean;
}

export const TaskRow: React.FC<TaskRowProps> = ({ task, compact = false }) => {
  const { preferences, completeTask, snoozeTask, deleteTask, setSelectedTask, startFocus } = useApp();
  const tz = preferences?.timezone || 'Asia/Kolkata';
  const overdue = isOverdue(task.due_at, task.status);
  const done = task.status === 'completed';

  return (
    <div className={`task-row ${overdue ? 'overdue' : ''} ${done ? 'completed' : ''}`}>
      <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start', flex: 1, minWidth: 0 }}>
        <button
          className={`btn btn-icon btn-sm ${done ? 'btn-success' : ''}`}
          style={{ width: 28, height: 28, marginTop: 1, flexShrink: 0 }}
          onClick={() => !done && completeTask(task.id)}
          disabled={done}
          title={done ? 'Completed' : 'Mark completed'}
          aria-label={done ? 'Completed' : `Complete ${task.title}`}
        >
          <Check size={14} />
        </button>

        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            className={`task-title ${done ? 'done' : ''}`}
            onClick={() => setSelectedTask(task)}
          >
            {task.title}
          </div>

          <div className="task-meta">
            <span
              className="badge"
              style={{
                background: `${task.category_color || '#6366f1'}22`,
                color: task.category_color || '#818cf8',
              }}
            >
              {task.category_name || task.category_slug || 'Personal'}
            </span>
            <span className={`badge badge-${task.priority}`}>{task.priority}</span>
            {overdue && <span className="badge badge-overdue">Overdue</span>}
            {task.due_at && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Clock size={12} />
                {formatLocalDateTime(task.due_at, tz)}
              </span>
            )}
            {task.follow_up_interval_minutes && !done && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <BellRing size={12} />
                Every {task.follow_up_interval_minutes}m
              </span>
            )}
            {task.recurrence_rule !== 'none' && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Repeat size={12} />
                {task.recurrence_rule}
              </span>
            )}
            {task.is_protected_deadline && (
              <span title="Protected deadline" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--warning)' }}>
                <ShieldAlert size={12} />
                Protected
              </span>
            )}
            {task.external_link && (
              <a
                href={task.external_link}
                target="_blank"
                rel="noreferrer"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
              >
                <ExternalLink size={12} />
                Link
              </a>
            )}
          </div>
        </div>
      </div>

      {!compact && (
        <div className="flex-wrap" style={{ flexShrink: 0 }}>
          {!done && (
            <>
              <button className="btn btn-sm" onClick={() => startFocus(task)} title="Start Focus Timer">
                <Play size={12} /> Focus
              </button>
              <button className="btn btn-sm" onClick={() => snoozeTask(task.id, 15)} title="Snooze 15m">
                +15m
              </button>
              <button className="btn btn-sm" onClick={() => setSelectedTask(task)}>
                Reschedule
              </button>
            </>
          )}
          <button
            className="btn btn-sm btn-danger"
            onClick={() => deleteTask(task.id)}
            title="Delete task"
            aria-label={`Delete ${task.title}`}
          >
            <Trash2 size={13} />
          </button>
        </div>
      )}
    </div>
  );
};
