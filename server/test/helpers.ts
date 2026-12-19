import { io as ioc, type Socket } from 'socket.io-client';
import { createApp, type App, type AppOptions } from '../src/app';
import type { Ack, JoinResult, RoomView } from '@shared/types';

export async function startServer(opts: AppOptions = {}) {
  const app = createApp({
    rateLimit: false,
    timing: { revealMs: 300, setterGraceMs: 400, hostGraceMs: 300, lobbyGraceMs: 2000, emptyRoomMs: 5000 },
    ...opts,
  });
  const port = await app.listen(0, '127.0.0.1');
  return { app, url: `http://127.0.0.1:${port}` };
}

export class TestClient {
  readonly socket: Socket;
  view: RoomView | null = null;
  readonly received: { event: string; payload: unknown }[] = [];
  session: JoinResult['session'] | null = null;

  constructor(url: string) {
    this.socket = ioc(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.onAny((event, payload) => {
      this.received.push({ event, payload });
      if (event === 'room:update') this.view = payload as RoomView;
    });
  }

  connected(): Promise<void> {
    if (this.socket.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.socket.once('connect', () => resolve());
      this.socket.once('connect_error', reject);
    });
  }

  emit<T = unknown>(event: string, payload: unknown = {}): Promise<Ack<T>> {
    return new Promise((resolve) => this.socket.emit(event, payload, (res: Ack<T>) => resolve(res)));
  }

  async ok<T = unknown>(event: string, payload: unknown = {}): Promise<T> {
    const res = await this.emit<T>(event, payload);
    if (!res.ok) throw new Error(`${event} failed: ${res.error.code} ${res.error.message}`);
    return res.data;
  }

  async create(name: string, settings: object = {}) {
    await this.connected();
    const r = await this.ok<JoinResult>('room:create', { name, avatar: 'fox', settings });
    this.session = r.session;
    this.view = r.room;
    return r;
  }

  async join(code: string, name: string, avatar = 'owl') {
    await this.connected();
    const r = await this.ok<JoinResult>('room:join', { code, name, avatar });
    this.session = r.session;
    this.view = r.room;
    return r;
  }

  get id() {
    return this.session!.playerId;
  }

  /** Every payload this client received, serialized — used to prove secrets never leak. */
  allTraffic(): string {
    return JSON.stringify(this.received);
  }

  close() {
    this.socket.close();
  }
}

export async function waitFor<T>(fn: () => T | undefined | null | false, timeout = 4000, label = 'condition'): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`timed out waiting for ${label}`);
}

export async function makeRoom(url: string, n: number, settings: object = {}) {
  const host = new TestClient(url);
  await host.create('Host', settings);
  const code = host.view!.code;
  const others: TestClient[] = [];
  for (let i = 1; i < n; i++) {
    const c = new TestClient(url);
    await c.join(code, `P${i + 1}`);
    others.push(c);
  }
  for (const c of others) await c.ok('player:ready', { ready: true });
  const all = [host, ...others];
  return { host, others, all, code };
}

export function byId(clients: TestClient[], id: string) {
  const c = clients.find((x) => x.id === id);
  if (!c) throw new Error('client not found');
  return c;
}

export type { App };
