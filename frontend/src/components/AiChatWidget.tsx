import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { getSpeechCapability, speakText, startVoiceRecognition, stopSpeaking } from '../lib/voice';
import type { AiChatResponse } from '../types';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  intent?: string;
  provider_used?: string;
  needs_confirmation?: boolean;
  proposed_action?: AiChatResponse['proposed_action'];
}

interface AiChatWidgetProps {
  compact?: boolean;
  resetSignal?: number;
}

const SAMPLE_PROMPTS = [
  'Remind me to eat lunch at 1 PM',
  'I need to finish three Python topics this week',
  'Schedule exercise every morning at 7 AM',
  'What are my pending tasks?',
  'What should I do next?',
  "Give me today's productivity report",
];

function renderFormattedText(text: string): React.ReactNode {
  return text.split('\n').map((line, idx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((part, pIdx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={pIdx}>{part.slice(2, -2)}</strong>;
      }
      return <React.Fragment key={pIdx}>{part}</React.Fragment>;
    });
    return (
      <div key={idx} style={{ marginTop: idx === 0 ? 0 : 4 }}>
        {parts}
      </div>
    );
  });
}

export const AiChatWidget: React.FC<AiChatWidgetProps> = ({ compact = false, resetSignal = 0 }) => {
  const { preferences, refreshTasks, refreshProjects, pushToast } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceSpeak, setVoiceSpeak] = useState(preferences?.voice_auto_speak ?? true);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const stopRecRef = useRef<(() => void) | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const speechCap = getSpeechCapability();

  useEffect(() => {
    if (resetSignal > 0) {
      setMessages([]);
      return;
    }
    api.get<Array<{ id: string; role: 'user' | 'assistant'; content: string; intent?: string; provider_used?: string }>>(
      '/ai/history?session_id=default&limit=30'
    )
      .then((rows) => {
        setMessages(rows);
      })
      .catch(() => {});
  }, [resetSignal]);

  useEffect(() => {
    if (preferences) {
      setVoiceSpeak(preferences.voice_auto_speak);
    }
  }, [preferences]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  const sendMessage = async (textToSend?: string, confirmPayload?: AiChatResponse['proposed_action']) => {
    const msg = (textToSend ?? input).trim();
    if (!msg || sending) return;

    setVoiceError(null);
    if (!confirmPayload) {
      setInput('');
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', content: msg }]);
    }
    setSending(true);
    try {
      const res = await api.post<AiChatResponse>('/ai/chat', {
        message: msg,
        session_id: 'default',
        confirm_proposed_action: Boolean(confirmPayload),
        proposed_payload: confirmPayload || null,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          intent: res.intent,
          provider_used: res.provider_used,
          needs_confirmation: res.needs_confirmation,
          proposed_action: res.proposed_action,
        },
      ]);

      if (res.created_tasks.length > 0 || res.updated_tasks.length > 0) {
        await Promise.all([refreshTasks(), refreshProjects()]);
      }
      if (voiceSpeak && speechCap.ttsSupported) {
        speakText(res.reply);
      }
    } catch (err) {
      pushToast({
        title: 'Assistant Error',
        body: err instanceof Error ? err.message : 'Could not process message',
        type: 'error',
      });
    } finally {
      setSending(false);
    }
  };

  const toggleVoice = () => {
    if (listening) {
      stopRecRef.current?.();
      setListening(false);
      return;
    }
    setVoiceError(null);
    setListening(true);
    stopRecRef.current = startVoiceRecognition(
      (transcript, isFinal) => {
        setInput(transcript);
        if (isFinal && transcript) {
          setListening(false);
          sendMessage(transcript);
        }
      },
      (errMsg) => {
        setVoiceError(errMsg);
        setListening(false);
      },
      () => {
        setListening(false);
      }
    );
  };

  return (
    <div
      className={compact ? '' : 'card'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: compact ? 440 : 'calc(100vh - 180px)',
        padding: compact ? 18 : 20,
      }}
    >
      <div className="card-header" style={{ marginBottom: 10 }}>
        <div className="card-title">
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: 'var(--pin-blush)',
              color: 'var(--accent)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Sparkles size={14} />
          </span>
          <span>Ask LifeOS</span>
          <span className="badge badge-low" style={{ fontSize: 11 }}>
            {preferences?.ai_provider || 'rule_based'}
          </span>
        </div>

        <div className="flex-wrap">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              if (voiceSpeak) stopSpeaking();
              setVoiceSpeak((v) => !v);
            }}
            title="Toggle voice responses (Text-to-Speech)"
          >
            {voiceSpeak ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span>{voiceSpeak ? 'Voice On' : 'Voice Off'}</span>
          </button>
        </div>
      </div>

      <div className="chat-messages" ref={listRef} style={{ flex: 1, minHeight: 180 }}>
        {messages.length === 0 ? (
          <div style={{ padding: '12px 2px' }}>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Tell me what you need to do or tap a quick prompt below:
            </div>
            <div className="flex-wrap">
              {SAMPLE_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="chip-btn"
                  onClick={() => sendMessage(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`chat-bubble ${m.role}`}>
              <div>{renderFormattedText(m.content)}</div>
              {m.needs_confirmation && m.proposed_action && (
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => sendMessage('Confirm proposed schedule', m.proposed_action)}
                  >
                    <CheckCircle2 size={14} /> Confirm & Apply
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {messages.length > 0 && (
        <div className="flex-wrap" style={{ marginTop: 10 }}>
          {['What should I do next?', 'What are my pending tasks?', 'Adjust my schedule'].map((q) => (
            <button key={q} type="button" className="chip-btn" onClick={() => sendMessage(q)}>
              {q}
            </button>
          ))}
        </div>
      )}

      {voiceError && (
        <div style={{ fontSize: 12, color: 'var(--warning)', marginTop: 8 }}>{voiceError}</div>
      )}

      {!compact && (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>
          {speechCap.note}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        style={{ display: 'flex', gap: 8, marginTop: 10 }}
      >
        <button
          type="button"
          className={`btn btn-icon ${listening ? 'mic-btn-active' : ''}`}
          onClick={toggleVoice}
          disabled={!speechCap.sttSupported}
          title={speechCap.sttSupported ? 'Voice input' : 'Speech recognition unsupported in this browser'}
          aria-label="Voice input"
        >
          {listening ? <MicOff size={16} /> : <Mic size={16} />}
        </button>

        <input
          className="input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={listening ? 'Listening...' : 'Ask or tell Life OS (e.g., "Remind me to revise Python at 8 PM")'}
        />

        <button type="submit" className="btn btn-primary" disabled={sending || !input.trim()}>
          <Send size={15} />
          <span>{sending ? '...' : 'Send'}</span>
        </button>
      </form>
    </div>
  );
};
