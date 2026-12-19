import { getDefaultWsUrl } from '../services/tiktokLive';
import type { AudioSettings, GameProgress, LiveSettings, LiveWinner } from '../types/game';

const KEYS = {
  progress: 'nexus_palavras_progress_v1',
  audio: 'nexus_palavras_audio_v1',
  liveSettings: 'nexus_palavras_live_settings_v1',
  liveWinners: 'nexus_palavras_live_winners_v1',
  liveUsedPhases: 'nexus_palavras_live_used_phases_v1',
};

const DEFAULT_PROGRESS: GameProgress = {
  currentPhaseId: 1,
  completedPhaseIds: [],
  phaseRecords: {},
  streak: 0,
  bestStreak: 0,
  roundsByPhase: {},
};

const DEFAULT_AUDIO: AudioSettings = {
  soundEnabled: true,
  voiceEnabled: true,
};

function safeRead<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

function safeReadArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeWrite(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export function loadProgress(): GameProgress {
  return safeRead<GameProgress>(KEYS.progress, DEFAULT_PROGRESS);
}

export function saveProgress(progress: GameProgress) {
  safeWrite(KEYS.progress, progress);
}

export function loadAudioSettings(): AudioSettings {
  return safeRead<AudioSettings>(KEYS.audio, DEFAULT_AUDIO);
}

export function saveAudioSettings(settings: AudioSettings) {
  safeWrite(KEYS.audio, settings);
}

export function loadLiveSettings(): LiveSettings {
  const defaultUrl = getDefaultWsUrl();
  const loaded = safeRead<LiveSettings>(KEYS.liveSettings, {
    wsUrl: defaultUrl,
    tiktokUsername: '',
    likeGoal: 500,
  });
  // Migrate stale localhost default automatically when opened on a phone / HTTPS domain
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    loaded.wsUrl === 'ws://localhost:3000'
  ) {
    return { ...loaded, wsUrl: defaultUrl };
  }
  return loaded;
}

export function saveLiveSettings(settings: LiveSettings) {
  safeWrite(KEYS.liveSettings, settings);
}

export function loadLiveWinners(): LiveWinner[] {
  return safeReadArray<LiveWinner>(KEYS.liveWinners);
}

export function saveLiveWinners(winners: LiveWinner[]) {
  safeWrite(KEYS.liveWinners, winners);
}

export function clearLiveWinners() {
  safeWrite(KEYS.liveWinners, []);
}

export function loadLiveUsedPhases(): number[] {
  return safeReadArray<number>(KEYS.liveUsedPhases);
}

export function saveLiveUsedPhases(ids: number[]) {
  safeWrite(KEYS.liveUsedPhases, ids);
}
