import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ELIMINATED_SECONDS, IMPOSTOR_SCORING } from '@shared/constants';
import { NoopPersistence } from '../src/db/persistence';
import { ContentService } from '../src/content';
import { Room } from '../src/game/room';
import type { RoomSettings } from '@shared/types';

const REVEAL_MS = 5000;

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
      timing: { revealMs: REVEAL_MS, setterGraceMs: 3000, hostGraceMs: 2000, lobbyGraceMs: 10_000, emptyRoomMs: 60_000 },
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

const imp = (room: Room) => room.currentRound!.imp!;
const spiesOf = (room: Room) => [...imp(room).impostors];
const civiliansOf = (room: Room) => imp(room).participants.filter((id) => !imp(room).impostors.has(id));
const aliveOf = (room: Room) => imp(room).participants.filter((id) => imp(room).alive.has(id));
const score = (room: Room, id: string) => room.players.get(id)!.score;

/** Every living player describes their word (a text that never contains any word). */
function describeAll(room: Room) {
  for (const id of aliveOf(room)) room.submitImpostorAnswer(id, '嗯嗯嗯，說不清楚');
}

/** Describe, then vote `target` out: everyone votes for it, the target votes for someone else. */
function voteOut(room: Room, target: string, targetVotesFor?: string) {
  describeAll(room);
  expect(room.currentRound!.phase).toBe('voting');
  const alive = aliveOf(room);
  for (const id of alive) {
    if (id === target) room.castVote(id, targetVotesFor ?? alive.find((x) => x !== id)!);
    else room.castVote(id, target);
  }
}

/** From the "eliminated" pause to the next turn. */
const nextTurn = () => vi.advanceTimersByTime(ELIMINATED_SECONDS * 1000);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('誰是臥底: setup and secrecy', () => {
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

  it('prepares a word pair, then deals one word to civilians and a similar one to the spy', async () => {
    const { room, ids } = setup(5);
    room.startGame(room.hostId);
    expect(room.currentRound!.phase).toBe('preparing');
    expect(room.viewFor(ids[0]).round!.impostor!.myRole).toBeNull();
    expect(room.viewFor(ids[0]).round!.impostor!.myWord).toBeNull();
    await flush();
    const r = room.currentRound!;
    expect(r.phase).toBe('answering');
    const { content } = imp(room);
    expect(content!.civilianWord).not.toBe(content!.spyWord);
    const [spy] = spiesOf(room);
    expect(spiesOf(room)).toHaveLength(1);
    expect(room.viewFor(spy).round!.impostor!.myWord).toBe(content!.spyWord);
    for (const id of civiliansOf(room)) {
      const v = room.viewFor(id).round!.impostor!;
      expect(v.myRole).toBe('player');
      expect(v.myWord).toBe(content!.civilianWord);
      expect(v.alive).toBe(true);
      expect(v.turn).toBe(1);
      expect(v.maxTurns).toBe(5);
    }
  });

  it('never tells anyone their role or the other word while playing', async () => {
    const { room, events } = setup(5);
    await start(room);
    const { civilianWord, spyWord } = imp(room).content!;
    const [spy] = spiesOf(room);
    const spyView = room.viewFor(spy);
    expect(spyView.round!.impostor!.myRole).toBe('player'); // same as everyone else
    expect(JSON.stringify(spyView)).not.toContain(civilianWord);
    for (const id of civiliansOf(room)) expect(JSON.stringify(room.viewFor(id))).not.toContain(spyWord);
    expect(spyView.players.every((p) => p.role === null)).toBe(true);
    // Broadcast notifications before the end never carry a word.
    const text = JSON.stringify(events);
    expect(text).not.toContain(civilianWord);
    expect(text).not.toContain(spyWord);
  });

  it('either word of a pair can end up as the spy word', async () => {
    const seen = new Set<boolean>();
    for (let i = 0; i < 30 && seen.size < 2; i++) {
      const random = i % 2 === 0 ? () => 0.1 : () => 0.9;
      const room = new Room(
        'SWAP',
        {
          persistence: new NoopPersistence(),
          content: new ContentService({ random }),
          onChange: () => {},
          onNotify: () => {},
          onEmpty: () => {},
        },
        { gameMode: 'impostor', impostorRounds: 1, categories: ['animals'] },
      );
      for (let j = 0; j < 3; j++) room.addPlayer({ name: `P${j}`, avatar: 'fox' });
      for (const id of [...room.players.keys()].slice(1)) room.setReady(id, true);
      await start(room);
      const c = room.currentRound!.imp!.content!;
      seen.add(c.civilianWord < c.spyWord);
      room.destroy();
    }
    expect(seen.size).toBe(2);
  });

  it('caps spies so they stay a minority', async () => {
    const small = setup(4, { impostorCount: 2 });
    await start(small.room);
    expect(spiesOf(small.room)).toHaveLength(1);
    const big = setup(5, { impostorCount: 2 });
    await start(big.room);
    expect(spiesOf(big.room)).toHaveLength(2);
  });

  it('rejects descriptions that say your own word, with the same message for everyone', async () => {
    const { room } = setup(4);
    await start(room);
    const { civilianWord, spyWord } = imp(room).content!;
    const [spy] = spiesOf(room);
    const [civ] = civiliansOf(room);
    expect(() => room.submitImpostorAnswer(civ, `就是${civilianWord}`)).toThrow(/不能直接說出你的詞語/);
    expect(() => room.submitImpostorAnswer(spy, `就是${spyWord}`)).toThrow(/不能直接說出你的詞語/);
    // The spy does not know the civilian word, so mentioning it is not blocked (and reveals nothing).
    expect(() => room.submitImpostorAnswer(spy, civilianWord)).not.toThrow();
  });

  it('hides descriptions until voting', async () => {
    const { room, ids } = setup(4);
    await start(room);
    const [a, b] = ids;
    room.submitImpostorAnswer(a, '嗯嗯嗯');
    expect(room.viewFor(b).round!.impostor!.descriptions.find((d) => d.playerId === a)).toEqual({
      playerId: a,
      submitted: true,
      text: null,
    });
    expect(room.viewFor(a).round!.impostor!.descriptions.find((d) => d.playerId === a)!.text).toBe('嗯嗯嗯');
    describeAll(room);
    expect(room.currentRound!.phase).toBe('voting');
    expect(room.viewFor(b).round!.impostor!.descriptions.every((d) => d.text)).toBe(true);
  });
});

describe('誰是臥底: elimination over several turns', () => {
  it('a voted-out player is out, cannot describe or vote, and nobody learns their role', async () => {
    const { room, events } = setup(5);
    await start(room);
    const [c0, c1] = civiliansOf(room);
    voteOut(room, c0);
    const r = room.currentRound!;
    expect(r.phase).toBe('eliminated');
    expect(r.summary).toBeNull();
    const v = room.viewFor(c1).round!.impostor!;
    expect(v.lastEliminatedId).toBe(c0);
    expect(v.eliminated).toEqual([{ playerId: c0, turn: 1 }]);
    expect(v.aliveIds).not.toContain(c0);
    expect(room.viewFor(c0).round!.impostor!.alive).toBe(false);
    expect(events.find((e) => e.event === 'impostor:eliminated')!.payload).toEqual({ playerId: c0, name: room.players.get(c0)!.name });
    // No points until the game is over, so scores cannot give roles away.
    for (const id of imp(room).participants) expect(score(room, id)).toBe(0);

    nextTurn();
    expect(room.currentRound!.phase).toBe('answering');
    expect(room.viewFor(c1).round!.impostor!.turn).toBe(2);
    expect(() => room.submitImpostorAnswer(c0, '嗯嗯嗯')).toThrow(/出局/);
    expect(room.viewFor(c1).round!.impostor!.descriptions.map((d) => d.playerId)).not.toContain(c0);
    // The game moves on without waiting for the eliminated player.
    describeAll(room);
    expect(room.currentRound!.phase).toBe('voting');
    expect(() => room.castVote(c0, c1)).toThrow(/出局/);
    expect(() => room.castVote(c1, c0)).toThrow(/已經出局/);
    expect(room.viewFor(c1).round!.impostor!.pastTurns).toHaveLength(1);
  });

  it('a tie sends nobody out', async () => {
    const { room } = setup(4);
    await start(room);
    const [spy] = spiesOf(room);
    const [c0, c1, c2] = civiliansOf(room);
    describeAll(room);
    room.castVote(c0, spy);
    room.castVote(c1, spy);
    room.castVote(c2, c0);
    room.castVote(spy, c0);
    expect(room.currentRound!.phase).toBe('eliminated');
    expect(room.viewFor(c0).round!.impostor!.lastEliminatedId).toBeNull();
    expect(aliveOf(room)).toHaveLength(4);
  });

  it('civilians win once every spy is out; points are credited only at the end', async () => {
    const { room } = setup(5);
    await start(room);
    const [spy] = spiesOf(room);
    const [c0, c1, c2, c3] = civiliansOf(room);
    // Turn 1: a civilian goes out (c0 voted for the spy).
    voteOut(room, c0, spy);
    nextTurn();
    // Turn 2: the spy goes out.
    voteOut(room, spy, c1);
    const r = room.currentRound!;
    expect(r.phase).toBe('reveal');
    expect(r.summary!.endReason).toBe('civilians_win');
    const s = r.summary!.impostor!;
    expect(s.winner).toBe('civilians');
    expect(s.impostors.map((i) => i.playerId)).toEqual([spy]);
    expect(s.players.find((p) => p.playerId === spy)).toMatchObject({ spy: true, eliminatedTurn: 2 });
    expect(s.players.find((p) => p.playerId === c0)).toMatchObject({ spy: false, eliminatedTurn: 1 });
    expect(s.turns).toHaveLength(2);

    const win = IMPOSTOR_SCORING.civiliansWin;
    const vote = IMPOSTOR_SCORING.correctVote;
    expect(score(room, c0)).toBe(vote + win); // voted for the spy in turn 1, then went out
    for (const id of [c1, c2, c3]) expect(score(room, id)).toBe(vote + win);
    expect(score(room, spy)).toBe(IMPOSTOR_SCORING.civilianOut); // one civilian went out
    // Everything is revealed at the end.
    expect(room.viewFor(c1).round!.summary!.impostor!.spyWord).toBe(imp(room).content!.spyWord);
  });

  it('spies win once they are no longer outnumbered, and gain points for every civilian out', async () => {
    const { room } = setup(4);
    await start(room);
    const [spy] = spiesOf(room);
    const [c0, c1, c2] = civiliansOf(room);
    voteOut(room, c0, c1);
    nextTurn();
    voteOut(room, c1, c2);
    const r = room.currentRound!;
    expect(r.phase).toBe('reveal');
    expect(r.summary!.endReason).toBe('spies_win');
    expect(r.summary!.impostor!.winner).toBe('spies');
    expect(score(room, spy)).toBe(2 * IMPOSTOR_SCORING.civilianOut + IMPOSTOR_SCORING.spiesWin);
    for (const id of [c0, c1, c2]) expect(score(room, id)).toBe(0);
    expect(r.summary!.impostor!.points).toEqual(
      expect.arrayContaining([
        { playerId: spy, points: 2 * IMPOSTOR_SCORING.civilianOut, reason: 'civilian_out' },
        { playerId: spy, points: IMPOSTOR_SCORING.spiesWin, reason: 'spies_win' },
      ]),
    );
  });

  it('with 3 players, voting out a civilian lets the spy win at once', async () => {
    const { room } = setup(3);
    await start(room);
    const [c0] = civiliansOf(room);
    voteOut(room, c0);
    expect(room.currentRound!.summary!.endReason).toBe('spies_win');
  });

  it('the spies win if the turn limit runs out (endless ties)', async () => {
    const { room } = setup(3);
    await start(room);
    for (let t = 0; t < 3; t++) {
      expect(room.currentRound!.phase).toBe('answering');
      vi.advanceTimersByTime(60_000); // nobody describes
      expect(room.currentRound!.phase).toBe('voting');
      vi.advanceTimersByTime(60_000); // nobody votes: nobody out
      if (t < 2) {
        expect(room.currentRound!.phase).toBe('eliminated');
        nextTurn();
      }
    }
    expect(room.currentRound!.phase).toBe('eliminated');
    nextTurn();
    const s = room.currentRound!.summary!;
    expect(s.endReason).toBe('spies_win');
    expect(s.impostor!.turns).toHaveLength(3);
    expect(s.impostor!.turns.every((t) => t.descriptions.every((d) => d.text === null))).toBe(true);
  });

  it('validates votes', async () => {
    const { room } = setup(4);
    await start(room);
    const [a, b] = imp(room).participants;
    expect(() => room.castVote(a, b)).toThrow(); // not voting yet
    describeAll(room);
    expect(() => room.castVote(a, a)).toThrow(/自己/);
    room.castVote(a, b);
    expect(room.viewFor(b).round!.impostor!.voted).toEqual([a]);
    expect(room.viewFor(b).round!.impostor!.myVote).toBeNull();
    expect(room.viewFor(a).round!.impostor!.myVote).toBe(b);
  });
});

describe('誰是臥底: games, leaving and joining', () => {
  it('plays the configured number of games with a new pair and fair spy picks each time', async () => {
    const { room } = setup(4, { impostorRounds: 4 });
    await start(room);
    const words: string[] = [];
    const spies: string[] = [];
    for (let i = 0; i < 4; i++) {
      const c = imp(room).content!;
      words.push(c.civilianWord, c.spyWord);
      const [spy] = spiesOf(room);
      spies.push(spy);
      voteOut(room, spy);
      expect(room.currentRound!.phase).toBe('reveal');
      vi.advanceTimersByTime(REVEAL_MS);
      await flush();
    }
    expect(room.status).toBe('finished');
    expect(new Set(words).size).toBe(8);
    // Fair selection: with 4 players and 4 games, everyone is the spy exactly once.
    expect(new Set(spies).size).toBe(4);
    expect(room.history).toHaveLength(4);
    expect(room.standings).toHaveLength(4);
  });

  it('a civilian who leaves is out without a vote; the game goes on', async () => {
    const { room } = setup(5);
    await start(room);
    const [c0] = civiliansOf(room);
    room.removePlayer(c0);
    expect(room.currentRound!.phase).toBe('answering');
    expect(aliveOf(room)).not.toContain(c0);
    describeAll(room);
    expect(room.currentRound!.phase).toBe('voting');
  });

  it('the civilians win if the spy leaves, and the game ends below 3 players', async () => {
    const { room, ids } = setup(4);
    await start(room);
    const [spy] = spiesOf(room);
    room.removePlayer(spy);
    expect(room.currentRound!.phase).toBe('reveal');
    expect(room.currentRound!.summary!.endReason).toBe('civilians_win');
    room.removePlayer(ids.find((id) => id !== spy && room.players.has(id))!);
    expect(room.status).toBe('finished');
  });

  it('late joiners watch the current game and play the next', async () => {
    const { room } = setup(3);
    await start(room);
    const late = room.addPlayer({ name: 'Late', avatar: 'owl' });
    const v = room.viewFor(late.id).round!.impostor!;
    expect(v.myRole).toBe('spectator');
    expect(v.myWord).toBeNull();
    expect(() => room.submitImpostorAnswer(late.id, '嗨')).toThrow();
    describeAll(room); // everyone except the spectator
    expect(room.currentRound!.phase).toBe('voting');
    const [spy] = spiesOf(room);
    for (const id of aliveOf(room)) room.castVote(id, id === spy ? civiliansOf(room)[0] : spy);
    expect(room.currentRound!.phase).toBe('reveal');
    vi.advanceTimersByTime(REVEAL_MS);
    await flush();
    expect(imp(room).participants).toContain(late.id);
  });
});
