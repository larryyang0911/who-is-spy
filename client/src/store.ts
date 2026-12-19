import { create } from 'zustand';
import type { RoomView, Session } from '@shared/types';
import {
  loadAppSettings,
  loadProfile,
  loadSession,
  saveAppSettings,
  saveProfile,
  type AppSettings,
  type Profile,
} from './lib/storage';

export type ToastKind = 'info' | 'success' | 'error' | 'warn';
export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

export type ConnState = 'connecting' | 'online' | 'offline';

interface State {
  conn: ConnState;
  replaced: boolean;
  room: RoomView | null;
  session: Session | null;
  /** true while trying to restore a saved session after load/reconnect */
  restoring: boolean;
  /** serverTime - clientTime (ms) */
  offset: number;
  toasts: Toast[];
  profile: Profile;
  appSettings: AppSettings;
  /** Bumped on my own guess results so UI can animate */
  guessFlash: { correct: boolean; n: number } | null;

  setRoom: (room: RoomView | null) => void;
  setProfile: (p: Partial<Profile>) => void;
  setAppSettings: (s: Partial<AppSettings>) => void;
  toast: (text: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
}

let toastId = 0;

export const useStore = create<State>((set, get) => ({
  conn: 'connecting',
  replaced: false,
  room: null,
  session: loadSession(),
  restoring: !!loadSession(),
  offset: 0,
  toasts: [],
  profile: loadProfile(),
  appSettings: loadAppSettings(),
  guessFlash: null,

  setRoom: (room) => set({ room }),
  setProfile: (p) => {
    const profile = { ...get().profile, ...p };
    saveProfile(profile);
    set({ profile });
  },
  setAppSettings: (s) => {
    const appSettings = { ...get().appSettings, ...s };
    saveAppSettings(appSettings);
    set({ appSettings });
  },
  toast: (text, kind = 'info') => {
    const id = ++toastId;
    set({ toasts: [...get().toasts.slice(-1), { id, kind, text }] });
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 3800 : 2600);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export const serverNow = () => Date.now() + useStore.getState().offset;

// Convenience selectors
export const useMe = () =>
  useStore((s) => (s.room ? s.room.players.find((p) => p.id === s.room!.meId) ?? null : null));
