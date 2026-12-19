import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  AnswerSubmitPayload,
  GuessResult,
  JoinResult,
  NotifyGuessResult,
  NotifyPlayer,
  NotifyQuestion,
  NotifyRoundStart,
  QuestionKind,
  RoomSettings,
  RoomView,
  RoundSummary,
  Standing,
  YesNo,
} from '@shared/types';
import { useStore } from './store';
import { addHistory, saveSession } from './lib/storage';
import { fx } from './lib/feedback';

export class RequestError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const SERVER_URL = (import.meta.env.VITE_SERVER_URL as string | undefined) || undefined;

export const socket: Socket = io(SERVER_URL ?? '', {
  autoConnect: false,
  reconnection: true,
  reconnectionDelay: 400,
  reconnectionDelayMax: 3000,
  timeout: 10_000,
});

const st = () => useStore.getState();

function request<T>(event: string, payload: object = {}, timeout = 10_000): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(timeout).emit(event, payload, (err: Error | null, res: Ack<T>) => {
      if (err) return reject(new RequestError('TIMEOUT', '連線逾時，請檢查網路後再試'));
      if (!res.ok) return reject(new RequestError(res.error.code, res.error.message));
      resolve(res.data);
    });
  });
}

function setJoined(r: JoinResult) {
  saveSession(r.session);
  useStore.setState({ session: r.session, room: r.room, replaced: false, restoring: false });
  updateOffset(r.room.serverNow);
}

function updateOffset(serverTime: number, rtt = 0) {
  // Keep the best (lowest-latency) estimate; snapshots give a rough fallback.
  const offset = serverTime + rtt / 2 - Date.now();
  const cur = st().offset;
  if (rtt > 0 || Math.abs(offset - cur) > 1500) useStore.setState({ offset });
}

function syncTime() {
  const t0 = Date.now();
  socket.timeout(5000).emit('time:sync', (err: Error | null, serverTime: number) => {
    if (err || typeof serverTime !== 'number') return;
    updateOffset(serverTime, Date.now() - t0);
  });
}

function clearSession(message?: string) {
  saveSession(null);
  useStore.setState({ session: null, room: null, restoring: false });
  if (message) st().toast(message, 'warn');
}

async function restore() {
  const session = st().session;
  if (!session) {
    useStore.setState({ restoring: false });
    return;
  }
  useStore.setState({ restoring: true });
  try {
    const r = await request<JoinResult>('player:reconnect', session);
    setJoined(r);
  } catch (e) {
    const err = e as RequestError;
    if (err.code === 'TIMEOUT') {
      useStore.setState({ restoring: false });
      return; // will retry on next connect
    }
    clearSession(err.code === 'ROOM_NOT_FOUND' ? '房間已關閉' : '無法回到房間，請重新加入');
  }
}

const nameOf = (id: string) => st().room?.players.find((p) => p.id === id)?.name ?? '';
const isMe = (id: string) => st().room?.meId === id;

let started = false;
export function startNetwork() {
  if (started) return;
  started = true;

  socket.on('connect', () => {
    useStore.setState({ conn: 'online' });
    syncTime();
    void restore();
  });
  socket.on('disconnect', () => useStore.setState({ conn: 'offline' }));
  socket.io.on('reconnect_attempt', () => useStore.setState({ conn: 'connecting' }));
  socket.on('connect_error', () => useStore.setState({ conn: 'offline', restoring: false }));

  socket.on('room:update', (view: RoomView) => {
    const s = st();
    if (s.session && view.meId !== s.session.playerId) return;
    useStore.setState({ room: view });
    updateOffset(view.serverNow);
  });

  socket.on('session:replaced', () => {
    useStore.setState({ replaced: true });
  });

  socket.on('room:closed', () => clearSession('房間已關閉'));

  socket.on('player:joined', (p: NotifyPlayer) => {
    if (isMe(p.playerId)) return;
    fx.join();
    if (st().room?.status === 'playing') st().toast(`${p.name} 中途加入了遊戲`);
  });
  socket.on('player:left', (p: NotifyPlayer) => {
    if (!isMe(p.playerId) && st().room?.status !== 'lobby') st().toast(`${p.name} 離開了房間`);
  });
  socket.on('player:disconnect', (p: NotifyPlayer) => {
    if (!isMe(p.playerId)) st().toast(`${p.name} 暫時斷線`, 'warn');
  });
  socket.on('player:reconnect', (p: NotifyPlayer) => {
    if (!isMe(p.playerId)) st().toast(`${p.name} 已重新連線`);
  });
  socket.on('room:host', (p: NotifyPlayer) => {
    st().toast(isMe(p.playerId) ? '你現在是房主' : `${p.name} 成為新的房主`);
  });
  socket.on('room:settings', () => {
    const room = st().room;
    if (room && room.hostId !== room.meId) st().toast('房主更新了遊戲設定，請重新確認準備');
  });
  socket.on('game:start', () => fx.roundStart());
  socket.on('round:start', (p: NotifyRoundStart) => {
    fx.roundStart();
    if (!p.setterId) return; // impostor mode: the role card says it all
    if (!isMe(p.setterId)) st().toast(`${p.setterName} 已出好題目，開始提問吧！`, 'success');
  });
  socket.on('question:submit', (p: NotifyQuestion) => {
    if (isMe(p.question.askerId)) return;
    fx.message();
  });
  socket.on('question:reply', (p: NotifyQuestion) => {
    if (isMe(p.question.askerId)) fx.message();
  });
  socket.on('guess:result', (p: NotifyGuessResult) => {
    if (isMe(p.playerId)) return;
    if (p.correct) {
      st().toast(`${p.name} 猜對了！+${p.points}`, 'success');
      fx.message();
    }
  });
  socket.on('impostor:last_chance', (p: NotifyPlayer) => {
    fx.reveal();
    if (isMe(p.playerId)) st().toast('你被抓到了！最後機會：猜出秘密答案', 'warn');
    else st().toast(`${p.name} 是臥底！等待最後一猜…`, 'success');
  });
  socket.on('round:end', (_p: { summary: RoundSummary }) => fx.reveal());
  socket.on('game:end', (p: { standings: Standing[] }) => {
    const room = st().room;
    if (!room) return;
    const mine = p.standings.find((s) => s.playerId === room.meId);
    addHistory({
      id: `${room.code}-${Date.now()}`,
      code: room.code,
      finishedAt: Date.now(),
      myPlayerId: room.meId,
      myRank: mine?.rank ?? 0,
      myScore: mine?.score ?? 0,
      players: p.standings.length,
      standings: p.standings,
      rounds: room.history.map((h) => ({ setterName: h.setterName, answer: h.answer, endReason: h.endReason })),
    });
  });

  // iOS Safari suspends sockets in background tabs: reconnect promptly when visible again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !socket.connected) socket.connect();
  });
  window.addEventListener('online', () => {
    if (!socket.connected) socket.connect();
  });

  socket.connect();
}

// ---------------------------------------------------------------- actions

export const api = {
  async createRoom(settings: Partial<RoomSettings>) {
    const { profile } = st();
    const r = await request<JoinResult>('room:create', {
      name: profile.name,
      avatar: profile.avatar,
      profileId: profile.profileId,
      settings,
    });
    setJoined(r);
    return r;
  },
  async joinRoom(code: string) {
    const { profile } = st();
    const r = await request<JoinResult>('room:join', {
      code: code.trim().toUpperCase(),
      name: profile.name,
      avatar: profile.avatar,
      profileId: profile.profileId,
    });
    setJoined(r);
    return r;
  },
  async leaveRoom() {
    try {
      if (socket.connected) await request('room:leave', {}, 4000);
    } finally {
      clearSession();
    }
  },
  /** Take the session back after it was opened in another tab. */
  reclaim() {
    useStore.setState({ replaced: false });
    if (!socket.connected) socket.connect();
    else void restore();
  },
  setReady: (ready: boolean) => request('player:ready', { ready }),
  updateSettings: (patch: Partial<RoomSettings>) => request('room:settings', patch),
  updateProfile: (patch: { name?: string; avatar?: string }) => request('player:profile', patch),
  startGame: () => request('game:start'),
  submitAnswer: (p: AnswerSubmitPayload) => request('answer:submit', p),
  askQuestion: (kind: QuestionKind, text: string) => request<string>('question:submit', { kind, text }),
  reply: (questionId: string, yesno?: YesNo, text?: string) => request('question:reply', { questionId, yesno, text }),
  async guess(text: string) {
    const r = await request<GuessResult>('guess:submit', { text });
    const prev = st().guessFlash;
    useStore.setState({ guessFlash: { correct: r.correct, n: (prev?.n ?? 0) + 1 } });
    if (r.correct) fx.correct();
    else fx.wrong();
    return r;
  },
  impostorAnswer: (text: string) => request('impostor:answer', { text }),
  vote: (targetId: string) => request('impostor:vote', { targetId }),
  async lastChance(text: string) {
    const r = await request<GuessResult>('impostor:guess', { text });
    if (r.correct) fx.correct();
    else fx.wrong();
    return r;
  },
  nextRound: () => request('round:next'),
  restart: () => request('game:restart'),
};

export function errorText(e: unknown): string {
  if (e instanceof RequestError) return e.message;
  return '發生錯誤，請再試一次';
}
