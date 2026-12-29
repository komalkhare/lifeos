import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { AiChatWidget } from '../components/AiChatWidget';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';

export const AssistantPage: React.FC = () => {
  const { pushToast } = useApp();
  const [resetTick, setResetTick] = useState(0);

  const clearHistory = async () => {
    try {
      await api.delete('/ai/history?session_id=default');
      setResetTick((n) => n + 1);
      pushToast({ title: 'Chat Cleared', body: 'Conversation history cleared.', type: 'info' });
    } catch (err) {
      pushToast({ title: 'Clear Failed', body: err instanceof Error ? err.message : 'Failed', type: 'error' });
    }
  };

  return (
    <div className="row-stack" style={{ gap: 12 }}>
      <div className="flex-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>AI Executive Studio</h2>
          <div className="muted">Talk or type naturally to create tasks, set follow-up reminders, break down goals, and adjust your schedule.</div>
        </div>
        <button className="btn btn-sm" onClick={clearHistory}>
          <Trash2 size={14} /> Clear Chat
        </button>
      </div>
      <AiChatWidget resetSignal={resetTick} />
    </div>
  );
};
