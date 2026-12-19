import type { Server, Socket } from 'socket.io';
import type { Ack, JoinResult } from '@shared/types';
import { E, GameError } from './game/errors';
import { RoomManager, normalizeCode } from './game/manager';
import type { Room } from './game/room';
import { IP_LIMITS, KeyedLimiter, SOCKET_LIMITS } from './rateLimit';
import { schemas, type EventName, type Payload } from './schemas';
import { log } from './log';

interface SocketData {
  code?: string;
  playerId?: string;
  ip: string;
}

type Ctx = { socket: Socket; data: SocketData };

export interface SocketLayerOptions {
  trustProxy: boolean;
  rateLimit: boolean;
}

/**
 * Wires Socket.IO to the RoomManager.
 * - All mutating actions are acknowledged with Ack<T>.
 * - State is pushed as per-player `room:update` snapshots, so secrets never leave the server.
 */
export class SocketLayer {
  readonly manager: RoomManager;
  private readonly playerSockets = new Map<string, string>(); // playerId -> socket id
  private readonly socketLimiter: KeyedLimiter;
  private readonly ipLimiter: KeyedLimiter;

  constructor(
    private readonly io: Server,
    makeManager: (hooks: ConstructorParameters<typeof RoomManager>[1]) => RoomManager,
    private readonly opts: SocketLayerOptions,
  ) {
    this.socketLimiter = new KeyedLimiter(SOCKET_LIMITS, opts.rateLimit);
    this.ipLimiter = new KeyedLimiter(IP_LIMITS, opts.rateLimit);
    this.manager = makeManager({
      onChange: (room) => this.broadcast(room),
      onNotify: (room, event, payload) => io.to(channel(room.code)).emit(event, payload),
      onRoomClosed: (room) => {
        io.to(channel(room.code)).emit('room:closed', { code: room.code });
        io.in(channel(room.code)).socketsLeave(channel(room.code));
      },
    });
    io.on('connection', (socket) => this.onConnection(socket));
  }

  stop() {
    this.socketLimiter.stop();
    this.ipLimiter.stop();
    this.manager.shutdown();
  }

  private broadcast(room: Room) {
    for (const p of room.players.values()) {
      const sid = this.playerSockets.get(p.id);
      if (sid) this.io.to(sid).emit('room:update', room.viewFor(p.id));
    }
  }

  private onConnection(socket: Socket) {
    const fwd = socket.handshake.headers['x-forwarded-for'];
    const ip =
      this.opts.trustProxy && typeof fwd === 'string' && fwd ? fwd.split(',')[0].trim() : socket.handshake.address;
    const data: SocketData = { ip };
    const ctx: Ctx = { socket, data };

    this.on(ctx, 'room:create', (p) => {
      this.detach(ctx, true);
      const room = this.manager.create(p.settings);
      const player = room.addPlayer({ name: p.name, avatar: p.avatar, profileId: p.profileId });
      return this.attach(ctx, room, player.id, player.token);
    });

    this.on(ctx, 'room:join', (p) => {
      const room = this.manager.get(p.code);
      if (!room || room.isDestroyed) throw E.roomNotFound();
      if (data.code === room.code && data.playerId && room.players.has(data.playerId)) {
        const me = room.players.get(data.playerId)!;
        return this.attach(ctx, room, me.id, me.token);
      }
      this.detach(ctx, true);
      const player = room.addPlayer({ name: p.name, avatar: p.avatar, profileId: p.profileId });
      return this.attach(ctx, room, player.id, player.token);
    });

    this.on(ctx, 'player:reconnect', (p) => {
      const room = this.manager.get(p.code);
      if (!room || room.isDestroyed) throw E.roomNotFound();
      const player = room.authenticate(p.playerId, p.token);
      if (data.playerId && data.playerId !== player.id) this.detach(ctx, true);
      return this.attach(ctx, room, player.id, player.token);
    });

    this.on(ctx, 'room:leave', () => {
      this.detach(ctx, true);
      return null;
    });

    this.on(ctx, 'room:settings', (p) => this.inRoom(ctx, (room, me) => room.updateSettings(me, p)));
    this.on(ctx, 'player:profile', (p) => this.inRoom(ctx, (room, me) => room.setProfile(me, p)));
    this.on(ctx, 'player:ready', (p) => this.inRoom(ctx, (room, me) => room.setReady(me, p.ready)));
    this.on(ctx, 'game:start', () => this.inRoom(ctx, (room, me) => room.startGame(me)));
    this.on(ctx, 'answer:submit', (p) =>
      this.inRoom(ctx, (room, me) => room.submitAnswer(me, p.answer, p.alternatives ?? [])),
    );
    this.on(ctx, 'question:submit', (p) =>
      this.inRoom(ctx, (room, me) => room.submitQuestion(me, p.kind, p.text).id),
    );
    this.on(ctx, 'question:reply', (p) =>
      this.inRoom(ctx, (room, me) => {
        room.replyQuestion(me, p.questionId, p.yesno, p.text);
        return null;
      }),
    );
    this.on(ctx, 'guess:submit', (p) => this.inRoom(ctx, (room, me) => room.submitGuess(me, p.text)));
    this.on(ctx, 'impostor:answer', (p) => this.inRoom(ctx, (room, me) => room.submitImpostorAnswer(me, p.text)));
    this.on(ctx, 'impostor:vote', (p) => this.inRoom(ctx, (room, me) => room.castVote(me, p.targetId)));
    this.on(ctx, 'impostor:guess', (p) => this.inRoom(ctx, (room, me) => room.submitLastChance(me, p.text)));
    this.on(ctx, 'round:next', () => this.inRoom(ctx, (room, me) => room.nextRound(me)));
    this.on(ctx, 'game:restart', () => this.inRoom(ctx, (room, me) => room.restart(me)));

    socket.on('time:sync', (ack: unknown) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    socket.on('disconnect', () => {
      this.detach(ctx, false);
      this.socketLimiter.forget(socket.id);
    });
  }

  /** Register a validated, rate-limited, acknowledged event handler. */
  private on<Ev extends EventName>(ctx: Ctx, event: Ev, handler: (payload: Payload<Ev>) => unknown) {
    ctx.socket.on(event as string, (raw: unknown, maybeAck: unknown) => {
      let ack = maybeAck as ((res: Ack<unknown>) => void) | undefined;
      if (typeof raw === 'function') {
        ack = raw as typeof ack;
        raw = {};
      }
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const ipLimited = event in IP_LIMITS && !this.ipLimiter.allow(ctx.data.ip, event);
        if (ipLimited || !this.socketLimiter.allow(ctx.socket.id, event)) throw E.rateLimited();
        const parsed = schemas[event].safeParse(raw ?? {});
        if (!parsed.success) {
          const first = parsed.error.issues[0];
          throw E.invalidPayload(first ? first.path.join('.') || first.message : undefined);
        }
        const data = handler(parsed.data as Payload<Ev>);
        reply({ ok: true, data: data ?? null });
      } catch (err) {
        if (err instanceof GameError) {
          reply({ ok: false, error: { code: err.code, message: err.message } });
        } else {
          log.error(`handler ${event} failed`, err);
          reply({ ok: false, error: { code: 'INTERNAL', message: '伺服器發生錯誤，請再試一次' } });
        }
      }
    });
  }

  private inRoom<T>(ctx: Ctx, fn: (room: Room, playerId: string) => T): T {
    const { code, playerId } = ctx.data;
    if (!code || !playerId) throw E.notInRoom();
    const room = this.manager.get(code);
    if (!room || room.isDestroyed || !room.players.has(playerId)) {
      ctx.data.code = undefined;
      ctx.data.playerId = undefined;
      throw E.notInRoom();
    }
    return fn(room, playerId);
  }

  private attach(ctx: Ctx, room: Room, playerId: string, token: string): JoinResult {
    const { socket, data } = ctx;
    const previous = this.playerSockets.get(playerId);
    if (previous && previous !== socket.id) {
      // Same player opened another tab / device: the newest connection wins.
      const old = this.io.sockets.sockets.get(previous);
      if (old) {
        old.emit('session:replaced', {});
        old.leave(channel(room.code));
        (old.data as Partial<SocketData>).code = undefined;
        old.disconnect(true);
      }
    }
    data.code = room.code;
    data.playerId = playerId;
    socket.data = data;
    this.playerSockets.set(playerId, socket.id);
    socket.join(channel(room.code));
    room.setOnline(playerId, true);
    return { room: room.viewFor(playerId), session: { playerId, token, code: room.code } };
  }

  /** leave=true: explicit leave (remove from room). leave=false: connection dropped. */
  private detach(ctx: Ctx, leave: boolean) {
    const { socket, data } = ctx;
    const { code, playerId } = data;
    if (!code || !playerId) return;
    data.code = undefined;
    data.playerId = undefined;
    socket.leave(channel(code));
    const isCurrent = this.playerSockets.get(playerId) === socket.id;
    if (isCurrent) this.playerSockets.delete(playerId);
    const room = this.manager.get(code);
    if (!room) return;
    if (leave) room.removePlayer(playerId);
    else if (isCurrent) room.setOnline(playerId, false);
  }
}

function channel(code: string) {
  return `room:${normalizeCode(code)}`;
}
