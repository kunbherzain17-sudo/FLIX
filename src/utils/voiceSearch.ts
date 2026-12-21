export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives?: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionLike;

export function getSpeechRecognitionConstructor(
  win: unknown = typeof window !== 'undefined' ? window : undefined
): SpeechRecognitionConstructorLike | null {
  if (!win || typeof win !== 'object') return null;
  const candidate = win as {
    SpeechRecognition?: SpeechRecognitionConstructorLike;
    webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
  };
  if (typeof candidate.SpeechRecognition === 'function') {
    return candidate.SpeechRecognition;
  }
  if (typeof candidate.webkitSpeechRecognition === 'function') {
    return candidate.webkitSpeechRecognition;
  }
  return null;
}

export function isVoiceSearchSupported(
  win: unknown = typeof window !== 'undefined' ? window : undefined
): boolean {
  return getSpeechRecognitionConstructor(win) !== null;
}

export function cleanVoiceSearchTranscript(raw: string): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?,;:۔।。]+$/g, '')
    .trim();
}

export function extractTranscriptFromRecognitionEvent(event: SpeechRecognitionEventLike): {
  transcript: string;
  isFinal: boolean;
} {
  const results = event?.results;
  if (!results || typeof results.length !== 'number' || results.length === 0) {
    return { transcript: '', isFinal: false };
  }

  let combined = '';
  let anyFinal = false;
  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    if (!result) continue;
    if (result.isFinal) anyFinal = true;
    const alt = result[0];
    if (alt && typeof alt.transcript === 'string') {
      combined += `${combined ? ' ' : ''}${alt.transcript}`;
    }
  }

  return {
    transcript: cleanVoiceSearchTranscript(combined),
    isFinal: anyFinal
  };
}

export function formatVoiceSearchError(errorCode?: string): string {
  switch (String(errorCode || '').toLowerCase()) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Allow mic access in your browser to search by voice.';
    case 'no-speech':
      return 'No speech detected. Tap the mic and say a movie or series name.';
    case 'audio-capture':
      return 'No microphone was detected on this device.';
    case 'network':
      return 'Voice search needs an active internet connection.';
    case 'aborted':
      return '';
    default:
      return 'Could not capture voice right now. Try speaking again or type to search.';
  }
}
