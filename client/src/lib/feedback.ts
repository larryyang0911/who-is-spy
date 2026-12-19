// Subtle generated sounds + haptics. No audio assets needed.
import { loadAppSettings } from './storage';

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** iOS requires audio to be unlocked by a user gesture. */
export function unlockAudio() {
  const a = audio();
  if (!a) return;
  const b = a.createBuffer(1, 1, 22050);
  const s = a.createBufferSource();
  s.buffer = b;
  s.connect(a.destination);
  s.start(0);
}

function tone(freqs: number[], dur = 0.12, type: OscillatorType = 'sine', gain = 0.05) {
  if (!loadAppSettings().sound) return;
  const a = audio();
  if (!a) return;
  let t = a.currentTime;
  for (const f of freqs) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
    t += dur * 0.8;
  }
}

function vibrate(pattern: number | number[]) {
  if (!loadAppSettings().haptics) return;
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore */
    }
  }
}

export const fx = {
  tap: () => vibrate(8),
  message: () => tone([660], 0.08, 'sine', 0.03),
  correct: () => {
    tone([523, 659, 784], 0.14, 'triangle', 0.05);
    vibrate([20, 40, 20]);
  },
  wrong: () => {
    tone([220], 0.14, 'sine', 0.04);
    vibrate(30);
  },
  roundStart: () => tone([440, 660], 0.12, 'triangle', 0.04),
  reveal: () => tone([392, 523, 659, 784], 0.16, 'triangle', 0.05),
  tick: () => tone([880], 0.05, 'square', 0.015),
  join: () => tone([587], 0.08, 'sine', 0.03),
};
