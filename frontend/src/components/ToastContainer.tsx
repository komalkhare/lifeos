import React from 'react';
import { BellRing, Check, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast, completeTask, snoozeTask } = useApp();

  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" role="region" aria-label="Live notifications">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="toast-card"
          style={{
            borderLeftColor:
              t.type === 'error'
                ? 'var(--danger)'
                : t.type === 'success'
                ? 'var(--success)'
                : 'var(--accent)',
          }}
        >
          <div className="flex-between" style={{ alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 13.5 }}>
              <BellRing size={15} />
              <span>{t.title}</span>
            </div>
            <button className="btn btn-icon btn-sm" style={{ width: 24, height: 24 }} onClick={() => dismissToast(t.id)}>
              <X size={13} />
            </button>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>{t.body}</div>
          {t.taskId && (
            <div className="flex-wrap" style={{ marginTop: 8 }}>
              <button
                className="btn btn-sm btn-success"
                onClick={async () => {
                  await completeTask(t.taskId!);
                  dismissToast(t.id);
                }}
              >
                <Check size={12} /> Complete
              </button>
              <button
                className="btn btn-sm"
                onClick={async () => {
                  await snoozeTask(t.taskId!, 15);
                  dismissToast(t.id);
                }}
              >
                Snooze 15m
              </button>
              <button
                className="btn btn-sm"
                onClick={async () => {
                  await snoozeTask(t.taskId!, 30);
                  dismissToast(t.id);
                }}
              >
                Snooze 30m
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
