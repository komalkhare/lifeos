// Modular Web Speech API wrapper for Voice Input (STT) and Voice Responses (TTS).
// Can be swapped or extended later with Whisper / external speech providers.

export interface SpeechCapability {
  sttSupported: boolean;
  ttsSupported: boolean;
  note: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionResultEvent {
  results: {
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
    length: number;
  };
}

function getRecognitionConstructor(): (new () => SpeechRecognitionInstance) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function getSpeechCapability(): SpeechCapability {
  const sttSupported = typeof window !== 'undefined' && Boolean(getRecognitionConstructor());
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const note = sttSupported
    ? 'Browser Speech Recognition is available (Chrome/Edge send audio to the browser vendor speech service and require an internet connection).'
    : 'Speech Recognition is not supported in this browser. Try Chrome or Edge, or type your command.';
  return { sttSupported, ttsSupported, note };
}

export function startVoiceRecognition(
  onTranscript: (text: string, isFinal: boolean) => void,
  onError: (errMsg: string) => void,
  onEnd: () => void,
  lang = 'en-IN'
): (() => void) | null {
  const Ctor = getRecognitionConstructor();
  if (!Ctor) {
    onError('Browser speech recognition is unavailable.');
    onEnd();
    return null;
  }

  const recognition = new Ctor();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.lang = lang;

  recognition.onresult = (event) => {
    let transcript = '';
    let isFinal = false;
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
      if (event.results[i].isFinal) isFinal = true;
    }
    onTranscript(transcript.trim(), isFinal);
  };

  recognition.onerror = (event) => {
    const code = event.error;
    if (code === 'network') {
      onError('Voice recognition requires an active internet connection in this browser.');
    } else if (code === 'not-allowed') {
      onError('Microphone permission was denied. Allow microphone access in browser settings.');
    } else if (code !== 'aborted') {
      onError(`Voice error: ${code}`);
    }
  };

  recognition.onend = () => {
    onEnd();
  };

  recognition.start();
  return () => {
    try {
      recognition.stop();
    } catch {
      // ignore
    }
  };
}

export function speakText(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const cleaned = text.replace(/\*\*/g, '').replace(/\n+/g, '. ');
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  } catch {
    // ignore speech synthesis errors
  }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
