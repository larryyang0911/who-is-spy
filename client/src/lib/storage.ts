import { AVATARS } from '@shared/constants';
import type { Session, Standing, RoundSummary } from '@shared/types';

const K = {
  profile: 'gt.profile.v1',
  settings: 'gt.settings.v1',
  session: 'gt.session.v1',
  history: 'gt.history.v1',
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function readRaw<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota — ignore */
  }
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // RFC4122 v4 fallback for older Safari
  const b = new Uint8Array(16);
  (globalThis.crypto as Crypto).getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface Profile {
  profileId: string;
  name: string;
  avatar: string;
}

export function loadProfile(): Profile {
  const p = read<Profile>(K.profile, {
    profileId: '',
    name: '',
    avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)],
  });
  if (!p.profileId) {
    p.profileId = uuid();
    write(K.profile, p);
  }
  return p;
}
export function saveProfile(p: Profile) {
  write(K.profile, p);
}

export interface AppSettings {
  sound: boolean;
  haptics: boolean;
  reducedMotion: boolean;
}
export const defaultAppSettings: AppSettings = { sound: true, haptics: true, reducedMotion: false };
export function loadAppSettings(): AppSettings {
  return read(K.settings, defaultAppSettings);
}
export function saveAppSettings(s: AppSettings) {
  write(K.settings, s);
}

export function loadSession(): Session | null {
  return readRaw<Session>(K.session);
}
export function saveSession(s: Session | null) {
  if (s) write(K.session, s);
  else
    try {
      localStorage.removeItem(K.session);
    } catch {
      /* ignore */
    }
}

export interface HistoryEntry {
  id: string; // room code + finish time
  code: string;
  finishedAt: number;
  myPlayerId: string;
  myRank: number;
  myScore: number;
  players: number;
  standings: Standing[];
  rounds: Pick<RoundSummary, 'setterName' | 'answer' | 'endReason'>[];
}
export function loadHistory(): HistoryEntry[] {
  return readRaw<HistoryEntry[]>(K.history) ?? [];
}
export function addHistory(e: HistoryEntry) {
  const list = loadHistory().filter((x) => x.id !== e.id);
  list.unshift(e);
  write(K.history, list.slice(0, 30));
}
export function clearAllData() {
  for (const k of Object.values(K)) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}
