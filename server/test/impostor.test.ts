import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMPOSTOR_SCORING } from '@shared/constants';
import { NoopPersistence } from '../src/db/persistence';
import { ContentService } from '../src/content';
import { Room } from '../src/game/room';
import type { RoomSettings } from '@shared/types';

function setup(n: number, settings: Partial<RoomSettings> = {}) {
  const events: { event: string; payload: any }[] = [];
  const room = new Room(
    'IMPO',
    {
      persistence: new NoopPersistence(),
      content: new ContentService(),
      onChange: () => {},
      onNotify: (_r, event, payload) => events.push({ event, payload }),
      onEmpty: () => {},
      timing: { revealMs: 5000, setterGraceMs: 3000, hostGraceMs: 2000, lobbyGraceMs: 10_000, emptyRoomMs: 60_000 },
    },
    { gameMode: 'impostor', impostorRounds: 3, answerSeconds: 60, voteSeconds: 60, ...settings },
  );
  const players = Array.from({ length: n }, (_, i) => room.addPlayer({ name: `P${i + 1}`, avatar: 'fox' }));
  for (const p of players.slice(1)) room.setReady(p.id, true);
  return { room, events, ids: players.map((p) => p.id) };
}

/** Let the async content preparation resolve. */
const flush = () => vi.advanceTimersByTimeAsync(0);

async function start(room: Room) {
  room.startGame(room.hostId);
  await flush();
}

const impostorsOf = (room: Room) => [...room.currentRound!.imp!.impostors];
const crewOf = (room: Room) => room.currentRound!.imp!.participants.filter((id) => !room.currentRound!.imp!.impostors.has(id));

function answerAll(room: Room) {
  const r = room.currentRound!;
  for (const id of r.imp!.participants) {
    room.submitImpostorAnswer(id, r.imp!.impostors.has(id) ? '我覺得很普通' : '看情況');
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('impostor mode: setup and secrecy', () => {
  it('a locked site keeps every room in impostor mode', () => {
    const room = new Room(
      'LOCK',
      { persistence: new NoopPersistence(), lockedMode: 'impostor', onChange: () => {}, onNotify: () => {}, onEmpty: () => {} },
      { gameMode: 'classic' },
    );
    expect(room.settings.gameMode).toBe('impostor');
    const host = room.addPlayer({ name: 'H', avatar: 'fox' });
    room.updateSettings(host.id, { gameMode: 'classic', impostorRounds: 4 });
    expect(room.settings.gameMode).toBe('impostor');
    expect(room.settings.impostorRounds).toBe(4);
    room.destroy();
  });

  it('needs at least 3 players', () => {
    const { room } = setup(2);
    expect(() => room.startGame(room.hostId)).toThrow(/3 位/);
  });

  it('prepares content before the round, then assigns roles', async () => {
    const { room, ids } = setup(4);
    room.startGame(room.hostId);
    expect(room.currentRound!.phase).toBe('preparing');
    expect(room.viewFor(ids[0]).round!.impostor!.myRole).toBeNull();
    await flush();
    const r = room.currentRound!;
    expect(r.phase).toBe('answering');
    expect(impostorsOf(room)).toHaveLength(1);
    expect(r.imp!.content!.question).toBeTruthy();
  });

  it('sends the secret to crew only, never to impostors', async () => {
    const { room, events } = setup(5);
    await start(room);
    const secret = room.currentRound!.answer!;
    const [imp] = impostorsOf(room);
    const crew = crewOf(room);

    const impView = room.viewFor(imp);
    expect(impView.round!.impostor!.myRole).toBe('impostor');
    expect(impView.round!.impostor!.secret).toBeNull();
    expect(impView.round!.impostor!.hint).toBeTruthy();
    expect(impView.round!.mySecret).toBeUndefined();
    // Nothing anywhere in the impostor's snapshot reveals the answer.
    expect(JSON.stringify(impView)).not.toContain(secret);

    for (const id of crew) {
      const v = room.viewFor(id).round!.impostor!;
      expect(v.myRole).toBe('crew');
      expect(v.secret).toBe(secret);
    }
    // Broadcast notifications before the reveal never carry the answer.
    expect(JSON.stringify(events)).not.toContain(secret);
  });

  it('caps impostors so they stay a minority', async () => {
    const small = setup(4, { impostorCount: 2 });
    await start(small.room);
    expect(impostorsOf(small.room)).toHaveLength(1);
    const big = setup(5, { impostorCount: 2 });
    await start(big.room);
    expect(impostorsOf(big.room)).toHaveLength(2);
  });

  it('rejects crew answers that give the secret away, but not impostor answers', async () => {
    const { room } = setup(4);
    await start(room);
    const secret = room.currentRound!.answer!;
    const [imp] = impostorsOf(room);
    const [crew] = crewOf(room);
    expect(() => room.submitImpostorAnswer(crew, `就是${secret}`)).toThrow(/太接近/);
    // An impostor must not learn the secret from an error message.
    expect(() => room.submitImpostorAnswer(imp, secret)).not.toThrow();
  });

  it('hides answers until voting', async () => {
    const { room, ids } = setup(4);
    await start(room);
    const [crew] = crewOf(room);
    room.submitImpostorAnswer(crew, '看情況');
    const other = ids.find((id) => id !== crew)!;
    const seen = room.viewFor(other).round!.impostor!.answers.find((a) => a.playerId === crew)!;
    expect(seen).toEqual({ playerId: crew, submitted: true, text: null });
    expect(room.viewFor(crew).round!.impostor!.answers.find((a) => a.playerId === crew)!.text).toBe('看情況');
  });
});

describe('impostor mode: rounds and scoring', () => {
  it('moves to voting once everyone answered, and reveals answers', async () => {
    const { room, ids } = setup(4);
    await start(room);
    answerAll(room);
    expect(room.currentRound!.phase).toBe('voting');
    expect(room.viewFor(ids[0]).round!.impostor!.answers.every((a) => a.text)).toBe(true);
  });

  it('caught impostor who misses the last chance: crew voters score', async () => {
    const { room } = setup(4);
    await start(room);
    const [imp] = impostorsOf(room);
    const crew = crewOf(room);
    answerAll(room);
    for (const id of crew) room.castVote(id, imp);
    room.castVote(imp, crew[0]);
    expect(room.currentRound!.phase).toBe('last_chance');
    expect(room.viewFor(crew[0]).round!.impostor!.lastChancePlayerId).toBe(imp);
    expect(() => room.submitLastChance(crew[0], '亂猜')).toThrow();
    expect(room.submitLastChance(imp, '完全猜錯的答案')).toEqual({ correct: false, points: 0 });
    const r = room.currentRound!;
    expect(r.phase).toBe('reveal');
    const s = r.summary!.impostor!;
    expect(s.caught).toBe(true);
    expect(s.accusedId).toBe(imp);
    for (const id of crew) expect(room.players.get(id)!.score).toBe(IMPOSTOR_SCORING.correctVote);
    expect(room.players.get(imp)!.score).toBe(0);
    expect(room.viewFor(imp).round!.summary!.answer).toBe(r.answer);
  });

  it('caught impostor who guesses the secret steals points', async () => {
    const { room } = setup(4);
    await start(room);
    const [imp] = impostorsOf(room);
    const secret = room.currentRound!.answer!;
    answerAll(room);
    for (const id of crewOf(room)) room.castVote(id, imp);
    room.castVote(imp, crewOf(room)[0]);
    expect(room.submitLastChance(imp, ` ${secret} `).correct).toBe(true);
    expect(room.players.get(imp)!.score).toBe(IMPOSTOR_SCORING.impostorSteal);
  });

  it('impostor escapes on a wrong accusation', async () => {
    const { room } = setup(4);
    await start(room);
    const [imp] = impostorsOf(room);
    const crew = crewOf(room);
    answerAll(room);
    room.castVote(imp, crew[0]);
    room.castVote(crew[1], crew[0]);
    room.castVote(crew[2], crew[0]);
    room.castVote(crew[0], crew[1]);
    const s = room.currentRound!.summary!.impostor!;
    expect(s.caught).toBe(false);
    expect(s.accusedId).toBe(crew[0]);
    expect(room.players.get(imp)!.score).toBe(IMPOSTOR_SCORING.impostorEscape);
  });

  it('a tie accuses nobody', async () => {
    const { room } = setup(4);
    await start(room);
    const [imp] = impostorsOf(room);
    const crew = crewOf(room);
    answerAll(room);
    room.castVote(crew[0], imp);
    room.castVote(crew[1], imp);
    room.castVote(crew[2], crew[0]);
    room.castVote(imp, crew[0]);
    const s = room.currentRound!.summary!.impostor!;
    expect(s.accusedId).toBeNull();
    expect(room.players.get(imp)!.score).toBe(IMPOSTOR_SCORING.impostorEscape);
    expect(room.players.get(crew[0])!.score).toBe(IMPOSTOR_SCORING.correctVote);
  });

  it('validates votes', async () => {
    const { room } = setup(4);
    await start(room);
    const [a, b] = room.currentRound!.imp!.participants;
    expect(() => room.castVote(a, b)).toThrow(); // not voting yet
    answerAll(room);
    expect(() => room.castVote(a, a)).toThrow(/自己/);
    room.castVote(a, b);
    expect(room.viewFor(b).round!.impostor!.voted).toEqual([a]);
    expect(room.viewFor(b).round!.impostor!.myVote).toBeNull();
  });

  it('advances on timeouts', async () => {
    const { room } = setup(4);
    await start(room);
    vi.advanceTimersByTime(60_000);
    expect(room.currentRound!.phase).toBe('voting');
    vi.advanceTimersByTime(60_000);
    expect(room.currentRound!.phase).toBe('reveal');
    expect(room.currentRound!.summary!.impostor!.answers.every((a) => a.text === null)).toBe(true);
  });

  it('plays the configured number of rounds with a different secret each round', async () => {
    const { room } = setup(4, { impostorRounds: 4 });
    await start(room);
    const answers: string[] = [];
    const impostors: string[] = [];
    for (let i = 0; i < 4; i++) {
      answers.push(room.currentRound!.answer!);
      impostors.push(...impostorsOf(room));
      vi.advanceTimersByTime(60_000);
      vi.advanceTimersByTime(60_000);
      expect(room.currentRound!.phase).toBe('reveal');
      vi.advanceTimersByTime(5000);
      await flush();
    }
    expect(room.status).toBe('finished');
    expect(new Set(answers).size).toBe(4);
    // Fair selection: with 4 players and 4 rounds, everyone is impostor exactly once.
    expect(new Set(impostors).size).toBe(4);
    expect(room.history).toHaveLength(4);
    expect(room.standings).toHaveLength(4);
  });

  it('ends the round when an impostor leaves, and the game below 3 players', async () => {
    const { room, ids } = setup(4);
    await start(room);
    const [imp] = impostorsOf(room);
    room.removePlayer(imp);
    expect(room.currentRound!.phase).toBe('reveal');
    expect(room.currentRound!.summary!.endReason).toBe('impostor_left');
    room.removePlayer(ids.find((id) => id !== imp && room.players.has(id))!);
    expect(room.status).toBe('finished');
  });

  it('a caught impostor who quits during the last chance forfeits; crew keep their points', async () => {
    const { room } = setup(4);
    await start(room);
    const [imp] = impostorsOf(room);
    const crew = crewOf(room);
    answerAll(room);
    for (const id of crew) room.castVote(id, imp);
    room.castVote(imp, crew[0]);
    expect(room.currentRound!.phase).toBe('last_chance');
    room.removePlayer(imp);
    expect(room.currentRound!.summary!.endReason).toBe('voted');
    for (const id of crew) expect(room.players.get(id)!.score).toBe(IMPOSTOR_SCORING.correctVote);
  });

  it('late joiners spectate the current round and play the next', async () => {
    const { room } = setup(3);
    await start(room);
    const late = room.addPlayer({ name: 'Late', avatar: 'owl' });
    const v = room.viewFor(late.id).round!.impostor!;
    expect(v.myRole).toBe('spectator');
    expect(v.secret).toBeNull();
    expect(v.hint).toBeNull();
    expect(() => room.submitImpostorAnswer(late.id, '嗨')).toThrow();
    answerAll(room); // everyone except the spectator
    expect(room.currentRound!.phase).toBe('voting');
    vi.advanceTimersByTime(60_000);
    vi.advanceTimersByTime(5000);
    await flush();
    expect(room.currentRound!.imp!.participants).toContain(late.id);
  });

  it('publishes no roles while playing', async () => {
    const { room, ids } = setup(4);
    await start(room);
    expect(room.viewFor(ids[0]).players.every((p) => p.role === null)).toBe(true);
  });
});
