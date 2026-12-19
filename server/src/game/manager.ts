import { randomInt } from 'node:crypto';
import { CODE_ALPHABET, CODE_LENGTH } from '@shared/constants';
import type { GameMode, RoomSettings } from '@shared/types';
import type { Persistence } from '../db/persistence';
import type { ContentService } from '../content';
import { Room, type RoomTiming } from './room';

export interface ManagerHooks {
  onChange: (room: Room) => void;
  onNotify: (room: Room, event: string, payload: unknown) => void;
  onRoomClosed?: (room: Room) => void;
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();

  constructor(
    private readonly persistence: Persistence,
    private readonly hooks: ManagerHooks,
    private readonly timing?: Partial<RoomTiming>,
    private readonly content?: ContentService,
    private readonly lockedMode?: GameMode,
  ) {}

  create(settings?: Partial<RoomSettings>): Room {
    const code = this.newCode();
    const room = new Room(
      code,
      {
        persistence: this.persistence,
        timing: this.timing,
        content: this.content,
        lockedMode: this.lockedMode,
        onChange: (r) => this.hooks.onChange(r),
        onNotify: (r, e, p) => this.hooks.onNotify(r, e, p),
        onEmpty: (r) => this.drop(r),
      },
      settings,
    );
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(normalizeCode(code));
  }

  drop(room: Room) {
    room.destroy();
    if (this.rooms.get(room.code) === room) this.rooms.delete(room.code);
    this.hooks.onRoomClosed?.(room);
  }

  shutdown() {
    for (const room of this.rooms.values()) room.destroy();
    this.rooms.clear();
  }

  private newCode(): string {
    for (let attempt = 0; attempt < 1000; attempt++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Unable to allocate a room code');
  }
}

export function normalizeCode(code: string): string {
  return code.normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}
