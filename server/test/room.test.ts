import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoopPersistence } from '../src/db/persistence';
import { Room } from '../src/game/room';
import type { RoomSettings } from '@shared/types';

function makeRoom(settings: Partial<RoomSettings> = {}) {
  const events: { event: string; payload: any }[] = [];
  let emptied = false;
  const room = new Room(
    'TEST',
    {
      persistence: new NoopPersistence(),
      onChange: () => {},
      onNotify: (_r, event, payload) => events.push({ event, payload }),
      onEmpty: () => {
        emptied = true;
      },
      timing: { revealMs: 5000, setterGraceMs: 3000, hostGraceMs: 2000, lobbyGraceMs: 10_000, emptyRoomMs: 60_000 },
    },
    settings,
  );
  return { room, events, isEmptied: () => emptied };
}

function setup(n: number, settings: Partial<RoomSettings> = {}) {
  const ctx = makeRoom(settings);
  const players = Array.from({ length: n }, (_, i) => ctx.room.addPlayer({ name: `P${i + 1}`, avatar: 'fox' }));
  for (const p of players.slice(1)) ctx.room.setReady(p.id, true);
  return { ...ctx, players, ids: players.map((p) => p.id) };
}

const setterOf = (room: Room) => room.currentRound!.setterId;
const guessersOf = (room: Room) => [...room.players.keys()].filter((id) => id !== setterOf(room));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('lobby', () => {
  it('first player is host; names are made unique', () => {
    const { room } = makeRoom();
    const a = room.addPlayer({ name: 'Amy', avatar: 'owl' });
    const b = room.addPlayer({ name: 'Amy', avatar: 'nope' });
    expect(room.hostId).toBe(a.id);
    expect(b.name).toBe('Amy 2');
    expect(b.avatar).toBe('fox'); // invalid avatar falls back
  });

  it('enforces max players', () => {
    const { room } = makeRoom({ maxPlayers: 2 });
    room.addPlayer({ name: 'a', avatar: 'fox' });
    room.addPlayer({ name: 'b', avatar: 'fox' });
    expect(() => room.addPlayer({ name: 'c', avatar: 'fox' })).toThrow(/人數已滿/);
  });

  it('requires 2 players and everyone ready; only host can start', () => {
    const { room } = makeRoom();
    const a = room.addPlayer({ name: 'a', avatar: 'fox' });
    expect(() => room.startGame(a.id)).toThrowError(expect.objectContaining({ code: 'NOT_ENOUGH_PLAYERS' }));
    const b = room.addPlayer({ name: 'b', avatar: 'fox' });
    expect(() => room.startGame(b.id)).toThrowError(expect.objectContaining({ code: 'NOT_HOST' }));
    expect(() => room.startGame(a.id)).toThrowError(expect.objectContaining({ code: 'NOT_ALL_READY' }));
    room.setReady(b.id, true);
    room.startGame(a.id);
    expect(room.status).toBe('playing');
  });

  it('host-only settings with clamping; changing settings resets ready', () => {
    const { room, ids } = setup(3);
    room.updateSettings(ids[0], { roundSeconds: 5, maxGuesses: 999, questionMode: 'yesno' });
    expect(room.settings.roundSeconds).toBe(30);
    expect(room.settings.maxGuesses).toBe(20);
    expect(room.settings.questionMode).toBe('yesno');
    expect(room.players.get(ids[1])!.ready).toBe(false);
    expect(() => room.updateSettings(ids[1], { roundSeconds: 60 })).toThrowError(
      expect.objectContaining({ code: 'NOT_HOST' }),
    );
    expect(() => room.updateSettings(ids[0], { maxPlayers: 2 })).toThrowError(
      expect.objectContaining({ code: 'MAX_BELOW_CURRENT' }),
    );
  });
});

describe('rounds and rotation', () => {
  it('every player is Question Setter exactly roundsPerPlayer times', () => {
    const { room, ids } = setup(4, { roundsPerPlayer: 2 });
    room.startGame(ids[0]);
    const setters: string[] = [];
    while (room.status === 'playing') {
      const s = setterOf(room);
      setters.push(s);
      room.submitAnswer(s, '答案');
      vi.advanceTimersByTime(room.settings.roundSeconds * 1000); // timeout
      vi.advanceTimersByTime(5000); // reveal
    }
    expect(setters).toHaveLength(8);
    for (const id of ids) expect(setters.filter((s) => s === id)).toHaveLength(2);
    // same order each cycle
    expect(setters.slice(0, 4)).toEqual(setters.slice(4));
    for (const p of room.players.values()) expect(p.setterRounds).toBe(2);
  });

  it('only the setter sees the secret; summary reveals it after the round', () => {
    const { room, ids } = setup(3);
    room.startGame(ids[0]);
    const s = setterOf(room);
    room.submitAnswer(s, '長頸鹿', ['giraffe']);
    expect(room.viewFor(s).round!.mySecret).toEqual({ answer: '長頸鹿', alternatives: ['giraffe'] });
    for (const g of guessersOf(room)) {
      const v = room.viewFor(g);
      expect(v.round!.mySecret).toBeUndefined();
      expect(JSON.stringify(v)).not.toContain('長頸鹿');
      expect(JSON.stringify(v)).not.toContain('giraffe');
    }
    vi.advanceTimersByTime(room.settings.roundSeconds * 1000);
    const v = room.viewFor(guessersOf(room)[0]);
    expect(v.round!.phase).toBe('reveal');
    expect(v.round!.summary!.answer).toBe('長頸鹿');
  });

  it('setter timeout skips the round without setter points', () => {
    const { room, ids } = setup(2);
    room.startGame(ids[0]);
    const s = setterOf(room);
    vi.advanceTimersByTime(room.settings.setterSeconds * 1000);
    expect(room.currentRound!.phase).toBe('reveal');
    expect(room.history[0].endReason).toBe('setter_timeout');
    expect(room.players.get(s)!.score).toBe(0);
  });

  it('rejects invalid transitions', () => {
    const { room, ids } = setup(2);
    room.startGame(ids[0]);
    const s = setterOf(room);
    const g = guessersOf(room)[0];
    expect(() => room.submitGuess(g, 'x')).toThrowError(expect.objectContaining({ code: 'WRONG_PHASE' }));
    expect(() => room.submitQuestion(g, 'yesno', '是動物嗎')).toThrowError(expect.objectContaining({ code: 'WRONG_PHASE' }));
    expect(() => room.submitAnswer(g, 'x')).toThrowError(expect.objectContaining({ code: 'NOT_SETTER' }));
    expect(() => room.submitAnswer(s, '!!!')).toThrowError(expect.objectContaining({ code: 'INVALID_ANSWER' }));
    room.submitAnswer(s, '貓');
    expect(() => room.submitAnswer(s, '狗')).toThrowError(expect.objectContaining({ code: 'WRONG_PHASE' }));
    expect(() => room.submitGuess(s, '貓')).toThrowError(expect.objectContaining({ code: 'SETTER_CANNOT' }));
    expect(() => room.setReady(g, false)).toThrowError(expect.objectContaining({ code: 'NOT_IN_LOBBY' }));
    expect(() => room.nextRound(ids[0])).toThrowError(expect.objectContaining({ code: 'WRONG_PHASE' }));
  });
});

describe('questions', () => {
  it('supports yes/no and open questions with setter replies', () => {
    const { room, ids } = setup(2);
    room.startGame(ids[0]);
    const s = setterOf(room);
    const g = guessersOf(room)[0];
    room.submitAnswer(s, '冰箱');
    const q1 = room.submitQuestion(g, 'yesno', '是電器嗎？');
    const q2 = room.submitQuestion(g, 'open', '通常放在哪裡？');
    expect(() => room.replyQuestion(g, q1.id, 'yes')).toThrowError(expect.objectContaining({ code: 'NOT_SETTER' }));
    expect(() => room.replyQuestion(s, q1.id)).toThrowError(expect.objectContaining({ code: 'INVALID_PAYLOAD' }));
    room.replyQuestion(s, q1.id, 'yes');
    room.replyQuestion(s, q2.id, undefined, '廚房');
    expect(() => room.replyQuestion(s, q1.id, 'no')).toThrowError(expect.objectContaining({ code: 'ALREADY_REPLIED' }));
    const qs = room.viewFor(g).round!.questions;
    expect(qs.map((q) => q.reply)).toEqual([{ yesno: 'yes' }, { text: '廚房' }]);
  });

  it('respects question mode and pending limit', () => {
    const { room, ids } = setup(2, { questionMode: 'yesno' });
    room.startGame(ids[0]);
    const s = setterOf(room);
    const g = guessersOf(room)[0];
    room.submitAnswer(s, '冰箱');
    expect(() => room.submitQuestion(g, 'open', '在哪？')).toThrowError(expect.objectContaining({ code: 'MODE_NOT_ALLOWED' }));
    room.submitQuestion(g, 'yesno', 'a');
    room.submitQuestion(g, 'yesno', 'b');
    room.submitQuestion(g, 'yesno', 'c');
    expect(() => room.submitQuestion(g, 'yesno', 'd')).toThrowError(expect.objectContaining({ code: 'TOO_MANY_PENDING' }));
    expect(() => room.submitQuestion(g, 'yesno', '   ')).toThrowError();
  });
});

describe('guessing and scoring', () => {
  it('first correct +10, later +5, setter +3; correct text hidden from feed', () => {
    const { room, ids } = setup(4);
    room.startGame(ids[0]);
    const s = setterOf(room);
    const [g1, g2, g3] = guessersOf(room);
    room.submitAnswer(s, 'Taipei 101', ['台北101']);
    expect(room.submitGuess(g1, 'tokyo tower')).toEqual({ correct: false, points: 0 });
    expect(room.submitGuess(g1, ' taipei-101 ')).toEqual({ correct: true, points: 10 });
    expect(room.submitGuess(g2, '台北 101！')).toEqual({ correct: true, points: 5 });
    const feed = room.viewFor(g3).round!.guesses;
    expect(feed.map((f) => f.text)).toEqual(['tokyo tower', null, null]);
    room.submitGuess(g3, 'TAIPEI101');
    // all guessed → round ends with all_correct
    expect(room.history[0].endReason).toBe('all_correct');
    expect(room.players.get(g1)!.score).toBe(10);
    expect(room.players.get(g2)!.score).toBe(5);
    expect(room.players.get(g3)!.score).toBe(5);
    expect(room.players.get(s)!.score).toBe(3);
    expect(room.players.get(g1)!.correctGuesses).toBe(1);
  });

  it('duplicate guesses never score twice and repeated wrong guesses are rejected', () => {
    const { room, ids } = setup(3);
    room.startGame(ids[0]);
    const s = setterOf(room);
    const [g1] = guessersOf(room);
    room.submitAnswer(s, '貓');
    room.submitGuess(g1, '狗');
    expect(() => room.submitGuess(g1, ' 狗！')).toThrowError(expect.objectContaining({ code: 'DUPLICATE_GUESS' }));
    room.submitGuess(g1, '貓');
    expect(() => room.submitGuess(g1, '貓')).toThrowError(expect.objectContaining({ code: 'ALREADY_CORRECT' }));
    expect(room.players.get(g1)!.score).toBe(10);
    expect(room.currentRound!.guessCounts.get(g1)).toBe(2);
  });

  it('first_correct rule ends the round immediately', () => {
    const { room, ids } = setup(3, { endRule: 'first_correct' });
    room.startGame(ids[0]);
    const s = setterOf(room);
    const [g1, g2] = guessersOf(room);
    room.submitAnswer(s, '貓');
    room.submitGuess(g1, '貓');
    expect(room.currentRound!.phase).toBe('reveal');
    expect(() => room.submitGuess(g2, '貓')).toThrowError(expect.objectContaining({ code: 'WRONG_PHASE' }));
  });

  it('max guesses per round', () => {
    const { room, ids } = setup(2, { maxGuesses: 2 });
    room.startGame(ids[0]);
    const s = setterOf(room);
    const [g] = guessersOf(room);
    room.submitAnswer(s, '貓');
    room.submitGuess(g, 'a');
    room.submitGuess(g, 'b');
    expect(() => room.submitGuess(g, 'c')).toThrowError(expect.objectContaining({ code: 'NO_GUESSES_LEFT' }));
  });

  it('nobody guesses: setter still gets completion points', () => {
    const { room, ids } = setup(2);
    room.startGame(ids[0]);
    const s = setterOf(room);
    room.submitAnswer(s, '貓');
    vi.advanceTimersByTime(room.settings.roundSeconds * 1000);
    expect(room.history[0].endReason).toBe('timeout');
    expect(room.history[0].correct).toEqual([]);
    expect(room.players.get(s)!.score).toBe(3);
  });

  it('final standings are sorted with shared ranks for ties', () => {
    const { room, ids } = setup(3);
    room.startGame(ids[0]);
    while (room.status === 'playing') {
      const s = setterOf(room);
      room.submitAnswer(s, '貓');
      vi.advanceTimersByTime(room.settings.roundSeconds * 1000);
      vi.advanceTimersByTime(5000);
    }
    expect(room.standings!.map((s) => s.score)).toEqual([3, 3, 3]);
    expect(room.standings!.map((s) => s.rank)).toEqual([1, 1, 1]);
  });
});

describe('special cases', () => {
  it('setter disconnect ends the round after the grace period; reconnect in time cancels it', () => {
    const { room, ids, events } = setup(3);
    room.startGame(ids[0]);
    const s = setterOf(room);
    room.submitAnswer(s, '貓');
    room.setOnline(s, false);
    vi.advanceTimersByTime(2000);
    room.setOnline(s, true);
    vi.advanceTimersByTime(5000);
    expect(room.currentRound!.phase).toBe('asking');
    room.setOnline(s, false);
    vi.advanceTimersByTime(3000);
    expect(room.currentRound!.phase).toBe('reveal');
    expect(room.history[0].endReason).toBe('setter_left');
    expect(room.players.get(s)!.score).toBe(0);
    expect(events.some((e) => e.event === 'player:disconnect')).toBe(true);
  });

  it('setter leaving ends the round immediately and removes their future turns', () => {
    const { room, ids } = setup(3, { roundsPerPlayer: 2 });
    room.startGame(ids[0]);
    const s = setterOf(room);
    room.submitAnswer(s, '貓');
    room.removePlayer(s);
    expect(room.history[0].endReason).toBe('setter_left');
    expect(room.totalRounds).toBe(5); // 6 - 1 future turn
  });

  it('host leaving transfers host; host offline transfers after grace', () => {
    const { room, ids } = setup(3);
    room.removePlayer(ids[0]);
    expect(room.hostId).toBe(ids[1]);
    room.setOnline(ids[1], false);
    vi.advanceTimersByTime(2000);
    expect(room.hostId).toBe(ids[2]);
  });

  it('game ends when fewer than 2 players remain', () => {
    const { room, ids } = setup(2);
    room.startGame(ids[0]);
    room.removePlayer(guessersOf(room)[0]);
    expect(room.status).toBe('finished');
    expect(room.standings).toHaveLength(1);
  });

  it('late joiner can guess and gets a setter turn at the end', () => {
    const { room, ids } = setup(2);
    room.startGame(ids[0]);
    const late = room.addPlayer({ name: 'Late', avatar: 'cat' });
    expect(late.joinedMidGame).toBe(true);
    expect(room.totalRounds).toBe(3);
    const s = setterOf(room);
    room.submitAnswer(s, '貓');
    expect(room.submitGuess(late.id, '貓').correct).toBe(true);
  });

  it('all_correct ignores offline guessers', () => {
    const { room, ids } = setup(3);
    room.startGame(ids[0]);
    const s = setterOf(room);
    const [g1, g2] = guessersOf(room);
    room.submitAnswer(s, '貓');
    room.submitGuess(g1, '貓');
    expect(room.currentRound!.phase).toBe('asking');
    room.setOnline(g2, false);
    expect(room.currentRound!.phase).toBe('reveal');
  });

  it('empty room is destroyed; abandoned room destroyed after timeout', () => {
    const a = setup(2);
    a.room.removePlayer(a.ids[0]);
    a.room.removePlayer(a.ids[1]);
    expect(a.isEmptied()).toBe(true);
    expect(a.room.isDestroyed).toBe(true);

    const b = setup(2);
    b.room.startGame(b.ids[0]);
    b.room.setOnline(b.ids[0], false);
    b.room.setOnline(b.ids[1], false);
    vi.advanceTimersByTime(60_000);
    expect(b.isEmptied()).toBe(true);
  });

  it('offline players are removed from the lobby after the grace period', () => {
    const { room, ids } = setup(3);
    room.setOnline(ids[2], false);
    vi.advanceTimersByTime(10_000);
    expect(room.players.has(ids[2])).toBe(false);
  });

  it('restart returns finished room to the lobby with reset scores', () => {
    const { room, ids } = setup(2);
    room.startGame(ids[0]);
    room.removePlayer(ids[1]);
    room.addPlayer({ name: 'b', avatar: 'fox' });
    expect(room.status).toBe('finished');
    room.restart(room.hostId);
    expect(room.status).toBe('lobby');
    for (const p of room.players.values()) expect(p.score).toBe(0);
  });
});
