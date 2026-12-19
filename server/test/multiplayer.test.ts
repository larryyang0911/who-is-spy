import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { App } from '../src/app';
import type { GuessResult, RoomView } from '@shared/types';
import { TestClient, byId, makeRoom, startServer, waitFor } from './helpers';
import { ContentService, type ContentGenerator } from '../src/content';

let app: App;
let url: string;
const clients: TestClient[] = [];
const track = (...cs: TestClient[]) => {
  clients.push(...cs);
  return cs;
};

beforeEach(async () => {
  ({ app, url } = await startServer());
});
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await app.close();
});

const setterClient = (all: TestClient[]) => byId(all, all[0].view!.round!.setterId);

describe('room system', () => {
  it('two players create, join, ready and see each other', async () => {
    const { host, others, all, code } = await makeRoom(url, 2);
    track(...all);
    expect(code).toMatch(/^[A-Z]{4}$/);
    await waitFor(() => host.view!.players.length === 2 && host.view!.players[1].ready, 2000, 'ready');
    expect(others[0].view!.players.map((p) => p.name)).toEqual(['Host', 'P2']);
    expect(host.view!.hostId).toBe(host.id);
  });

  it('eight players can join; a ninth is rejected', async () => {
    const { all, code } = await makeRoom(url, 8);
    track(...all);
    await waitFor(() => all.every((c) => c.view!.players.length === 8), 3000, '8 players');
    const ninth = track(new TestClient(url))[0];
    await ninth.connected();
    const res = await ninth.emit('room:join', { code, name: 'Nine', avatar: 'fox' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('ROOM_FULL');
  });

  it('joining a missing room and invalid payloads return errors', async () => {
    const c = track(new TestClient(url))[0];
    await c.connected();
    const missing = await c.emit('room:join', { code: 'ZZZZ', name: 'x', avatar: 'fox' });
    expect(missing).toMatchObject({ ok: false, error: { code: 'ROOM_NOT_FOUND' } });
    const bad = await c.emit('room:join', { code: 123 });
    expect(bad).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
    const notIn = await c.emit('guess:submit', { text: 'x' });
    expect(notIn).toMatchObject({ ok: false, error: { code: 'NOT_IN_ROOM' } });
  });

  it('room codes are case-insensitive', async () => {
    const host = track(new TestClient(url))[0];
    await host.create('Host');
    const c = track(new TestClient(url))[0];
    await c.join(host.view!.code.toLowerCase(), 'Lower');
    expect(c.view!.code).toBe(host.view!.code);
  });
});

describe('full game', () => {
  it('two players play a complete game with rotation, questions, guesses and final leaderboard', async () => {
    const { host, all } = await makeRoom(url, 2);
    track(...all);
    await host.ok('game:start');
    const setters: string[] = [];

    for (let round = 0; round < 2; round++) {
      await waitFor(() => all.every((c) => c.view?.round?.index === round && c.view.round.phase === 'setting'), 3000, `round ${round}`);
      const setter = setterClient(all);
      const guesser = all.find((c) => c !== setter)!;
      setters.push(setter.id);
      expect(setter.view!.round!.setterId).toBe(setter.id);

      const secret = round === 0 ? '珍珠奶茶' : 'Eiffel Tower';
      await setter.ok('answer:submit', { answer: secret, alternatives: round === 0 ? ['bubble tea'] : ['艾菲爾鐵塔'] });
      await waitFor(() => guesser.view?.round?.phase === 'asking', 2000, 'asking');

      const qid = await guesser.ok<string>('question:submit', { kind: 'yesno', text: '是食物嗎？' });
      const qid2 = await guesser.ok<string>('question:submit', { kind: 'open', text: '在哪裡可以找到？' });
      await waitFor(() => setter.view?.round?.questions.length === 2, 2000, 'questions');
      await setter.ok('question:reply', { questionId: qid, yesno: round === 0 ? 'yes' : 'no' });
      await setter.ok('question:reply', { questionId: qid2, text: round === 0 ? '飲料店' : '巴黎' });
      await waitFor(() => guesser.view?.round?.questions.every((q) => q.reply), 2000, 'replies');

      const wrong = await guesser.ok<GuessResult>('guess:submit', { text: '咖啡' });
      expect(wrong).toEqual({ correct: false, points: 0 });
      const right = await guesser.ok<GuessResult>('guess:submit', { text: round === 0 ? 'Bubble Tea!' : 'eiffel tower' });
      expect(right).toEqual({ correct: true, points: 10 });

      // Single guesser correct → all_correct → reveal
      await waitFor(() => guesser.view?.round?.phase === 'reveal', 2000, 'reveal');
      expect(guesser.view!.round!.summary!.answer).toBe(secret);
      expect(guesser.view!.round!.summary!.correct[0].points).toBe(10);
    }

    await waitFor(() => all.every((c) => c.view?.status === 'finished'), 3000, 'finished');
    expect(new Set(setters).size).toBe(2); // both players were Question Setter
    const standings = host.view!.standings!;
    // each: +10 guessing, +3 setting
    expect(standings.map((s) => s.score)).toEqual([13, 13]);
    expect(standings.every((s) => s.correctGuesses === 1 && s.setterRounds === 1)).toBe(true);
    expect(host.view!.history).toHaveLength(2);
    const events = host.received.map((r) => r.event);
    for (const e of ['game:start', 'round:start', 'question:submit', 'question:reply', 'guess:result', 'round:end', 'score:update', 'game:end', 'game:update']) {
      expect(events).toContain(e);
    }
  });

  it('eight-player game: secret answers never reach non-setters before reveal', async () => {
    const { host, all } = await makeRoom(url, 8, { roundSeconds: 30 });
    track(...all);
    await host.ok('game:start');
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
    const setter = setterClient(all);
    const SECRET = '獨角獸冰淇淋';
    const ALT = 'unicorn-icecream-zz';
    await setter.ok('answer:submit', { answer: SECRET, alternatives: [ALT] });
    const guessers = all.filter((c) => c !== setter);
    await waitFor(() => guessers.every((c) => c.view?.round?.phase === 'asking'), 2000, 'asking');

    // A few guessers get it right — the correct guess text must not leak either.
    await guessers[0].ok('guess:submit', { text: SECRET });
    await guessers[1].ok('guess:submit', { text: ALT });
    await guessers[2].ok('guess:submit', { text: '冰淇淋' });
    await waitFor(() => guessers[6].view?.round?.guesses.length === 3, 2000, 'feed');

    for (const g of guessers) {
      const traffic = g.allTraffic();
      expect(traffic).not.toContain(SECRET);
      expect(traffic).not.toContain(ALT);
      expect(traffic).not.toContain('unicorn');
    }
    expect(setter.view!.round!.mySecret!.answer).toBe(SECRET);

    // The rest guess correctly → round ends → now everyone may see it.
    for (const g of guessers.slice(2)) await g.ok('guess:submit', { text: SECRET });
    await waitFor(() => guessers.every((c) => c.view?.round?.phase === 'reveal'), 2000, 'reveal');
    expect(guessers[3].view!.round!.summary!.answer).toBe(SECRET);
    const pts = Object.fromEntries(guessers.map((g) => [g.id, g.view!.players.find((p) => p.id === g.id)!.score]));
    expect(pts[guessers[0].id]).toBe(10);
    expect(Object.values(pts).filter((p) => p === 5)).toHaveLength(6);
  });

  it('simultaneous correct guesses: exactly one first (+10), others +5', async () => {
    const { host, all } = await makeRoom(url, 8);
    track(...all);
    await host.ok('game:start');
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
    const setter = setterClient(all);
    await setter.ok('answer:submit', { answer: '貓' });
    const guessers = all.filter((c) => c !== setter);
    await waitFor(() => guessers.every((c) => c.view?.round?.phase === 'asking'), 2000, 'asking');
    const results = await Promise.all(guessers.map((g) => g.ok<GuessResult>('guess:submit', { text: '貓' })));
    expect(results.filter((r) => r.points === 10)).toHaveLength(1);
    expect(results.filter((r) => r.points === 5)).toHaveLength(6);
  });

  it('duplicate correct guess submissions do not grant repeated points', async () => {
    const { host, all } = await makeRoom(url, 3);
    track(...all);
    await host.ok('game:start');
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
    const setter = setterClient(all);
    await setter.ok('answer:submit', { answer: 'Apple' });
    const g = all.find((c) => c !== setter)!;
    await waitFor(() => g.view?.round?.phase === 'asking', 2000, 'asking');
    const burst = await Promise.all([1, 2, 3, 4, 5].map(() => g.emit<GuessResult>('guess:submit', { text: 'apple' })));
    expect(burst.filter((r) => r.ok)).toHaveLength(1);
    expect(burst.filter((r) => !r.ok).map((r) => (!r.ok ? r.error.code : ''))).toEqual(Array(4).fill('ALREADY_CORRECT'));
    await waitFor(() => g.view!.players.find((p) => p.id === g.id)!.score === 10, 2000, 'score');
  });

  it('players cannot perform actions belonging to other roles', async () => {
    const { host, others, all } = await makeRoom(url, 3);
    track(...all);
    expect(await others[0].emit('game:start')).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    expect(await others[0].emit('room:settings', { roundSeconds: 60 })).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    await host.ok('game:start');
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
    const setter = setterClient(all);
    const g = all.find((c) => c !== setter)!;
    expect(await g.emit('answer:submit', { answer: 'x' })).toMatchObject({ ok: false, error: { code: 'NOT_SETTER' } });
    await setter.ok('answer:submit', { answer: '貓' });
    await waitFor(() => g.view?.round?.phase === 'asking', 2000, 'asking');
    expect(await setter.emit('guess:submit', { text: '貓' })).toMatchObject({ ok: false, error: { code: 'SETTER_CANNOT' } });
    const qid = await g.ok<string>('question:submit', { kind: 'yesno', text: '?' + 'x' });
    expect(await g.emit('question:reply', { questionId: qid, yesno: 'yes' })).toMatchObject({ ok: false, error: { code: 'NOT_SETTER' } });
  });
});

describe('connections', () => {
  it('a player can reconnect with their session and keep their score', async () => {
    const { host, others, all } = await makeRoom(url, 3);
    track(...all);
    await host.ok('game:start');
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
    const setter = setterClient(all);
    await setter.ok('answer:submit', { answer: '貓' });
    const g = all.find((c) => c !== setter)!;
    await waitFor(() => g.view?.round?.phase === 'asking', 2000, 'asking');
    await g.ok('guess:submit', { text: '貓' });
    const session = g.session!;
    g.close();
    await waitFor(() => setter.view?.players.find((p) => p.id === session.playerId)?.online === false, 2000, 'offline');

    const back = track(new TestClient(url))[0];
    await back.connected();
    const res = await back.ok<{ room: RoomView }>('player:reconnect', session);
    expect(res.room.meId).toBe(session.playerId);
    expect(res.room.round!.iAmCorrect).toBe(true);
    expect(res.room.players.find((p) => p.id === session.playerId)!.score).toBe(10);
    await waitFor(() => setter.view?.players.find((p) => p.id === session.playerId)?.online === true, 2000, 'online');

    // Wrong token is rejected
    const evil = track(new TestClient(url))[0];
    await evil.connected();
    const bad = await evil.emit('player:reconnect', { ...session, token: 'x'.repeat(32) });
    expect(bad).toMatchObject({ ok: false, error: { code: 'BAD_SESSION' } });
    void others;
  });

  it('the Question Setter disconnecting ends the round after the grace period and the game continues', async () => {
    const { host, all } = await makeRoom(url, 3);
    track(...all);
    await host.ok('game:start');
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
    const setter = setterClient(all);
    await setter.ok('answer:submit', { answer: '貓' });
    const rest = all.filter((c) => c !== setter);
    setter.close();
    await waitFor(() => rest[0].view?.round?.phase === 'reveal', 3000, 'setter_left reveal');
    expect(rest[0].view!.round!.summary!.endReason).toBe('setter_left');
    await waitFor(() => rest[0].view?.round?.index === 1, 3000, 'next round');
  });

  it('the host leaving transfers host rights', async () => {
    const { host, others, all } = await makeRoom(url, 3);
    track(...all);
    await host.ok('room:leave');
    await waitFor(() => others[0].view?.players.length === 2, 2000, 'left');
    expect(others[0].view!.hostId).toBe(others[0].id);
    await others[0].ok('room:settings', { roundSeconds: 90 });
  });

  it('a player can join after the game starts and is given a turn', async () => {
    const { host, all, code } = await makeRoom(url, 2);
    track(...all);
    await host.ok('game:start');
    const late = track(new TestClient(url))[0];
    const r = await late.join(code, 'Late');
    expect(r.room.status).toBe('playing');
    expect(r.room.round!.total).toBe(3);
    expect(r.room.players.find((p) => p.id === late.id)!.joinedMidGame).toBe(true);
  });

  it('opening a second tab with the same session replaces the first', async () => {
    const { host, all } = await makeRoom(url, 2);
    track(...all);
    const session = host.session!;
    const tab2 = track(new TestClient(url))[0];
    await tab2.connected();
    const res = await tab2.ok<{ room: RoomView }>('player:reconnect', session);
    await waitFor(() => host.received.some((r) => r.event === 'session:replaced'), 2000, 'replaced');
    await waitFor(() => !host.socket.connected, 2000, 'old tab disconnected');
    // Still online (new tab), still host, and the new tab can act
    expect(res.room.hostId).toBe(session.playerId);
    expect(res.room.players.find((p) => p.id === session.playerId)!.online).toBe(true);
    await tab2.ok('room:settings', { roundSeconds: 90 });
  });

  it('everyone leaving deletes the room', async () => {
    const { all, code } = await makeRoom(url, 2);
    track(...all);
    for (const c of all) await c.ok('room:leave');
    expect(app.layer.manager.get(code)).toBeUndefined();
  });
});

describe('rate limiting', () => {
  it('limits guess spam per connection', async () => {
    const limited = await startServer({ rateLimit: true });
    const { host, all } = await makeRoom(limited.url, 2);
    try {
      await host.ok('game:start');
      await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
      const setter = setterClient(all);
      await setter.ok('answer:submit', { answer: '貓' });
      const g = all.find((c) => c !== setter)!;
      await waitFor(() => g.view?.round?.phase === 'asking', 2000, 'asking');
      const results = await Promise.all(Array.from({ length: 15 }, (_, i) => g.emit('guess:submit', { text: `x${i}` })));
      const limitedCount = results.filter((r) => !r.ok && r.error.code === 'RATE_LIMITED').length;
      expect(limitedCount).toBeGreaterThanOrEqual(6);
    } finally {
      for (const c of all) c.close();
      await limited.app.close();
    }
  });
});

describe('impostor mode over sockets (AI content)', () => {
  it('plays a round with AI content; impostors never receive the secret before the reveal', async () => {
    await app.close();
    let calls = 0;
    const generator: ContentGenerator = {
      name: 'fake-ai',
      async generate(req) {
        calls++;
        return req.slots.map((category, i) => ({
          category,
          answer: ['熱氣球', '旋轉木馬', '電子鍋', '降落傘', '霓虹燈', '彈珠台'][(calls * 3 + i) % 6],
          alternatives: [],
          question: ['它最常出現在哪個地方？', '你會和誰一起分享它？', '它讓你聯想到哪一種顏色？'][i % 3],
          hint: '神秘物品',
        }));
      },
    };
    ({ app, url } = await startServer({ content: new ContentService({ generator }) }));
    const { host, all } = await makeRoom(url, 4, { gameMode: 'impostor', impostorRounds: 3 });
    track(...all);
    await host.ok('game:start');
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'answering'), 3000, 'answering');
    const views = all.map((c) => c.view!.round!.impostor!);
    expect(views[0].source).toBe('ai');
    const secret = views.find((v) => v.myRole === 'crew')!.secret!;
    const impostors = all.filter((c) => c.view!.round!.impostor!.myRole === 'impostor');
    const crew = all.filter((c) => c.view!.round!.impostor!.myRole === 'crew');
    expect(impostors).toHaveLength(1);
    expect(crew.every((c) => c.view!.round!.impostor!.secret === secret)).toBe(true);
    expect(calls).toBeLessThanOrEqual(2); // batched per game, not per player

    for (const c of crew) await c.ok('impostor:answer', { text: '看心情' });
    await impostors[0].ok('impostor:answer', { text: '很常見' });
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'voting'), 2000, 'voting');
    // Up to here the impostor's whole socket traffic is free of the secret.
    expect(impostors[0].allTraffic()).not.toContain(secret);

    for (const c of crew) await c.ok('impostor:vote', { targetId: impostors[0].id });
    const bad = await impostors[0].emit('impostor:vote', { targetId: impostors[0].id });
    expect(bad).toMatchObject({ ok: false, error: { code: 'CANNOT_VOTE_SELF' } });
    await impostors[0].ok('impostor:vote', { targetId: crew[0].id });
    await waitFor(() => impostors[0].view?.round?.phase === 'last_chance', 2000, 'last chance');
    expect(impostors[0].allTraffic()).not.toContain(secret);
    const r = await impostors[0].ok<GuessResult>('impostor:guess', { text: '猜不到' });
    expect(r.correct).toBe(false);
    await waitFor(() => all.every((c) => c.view?.round?.phase === 'reveal'), 2000, 'reveal');
    expect(impostors[0].view!.round!.summary!.answer).toBe(secret);
    for (const c of crew) expect(c.view!.players.find((p) => p.id === c.id)!.score).toBe(3);
  });

  it('rejects impostor actions in classic mode and invalid settings', async () => {
    const { host, all } = await makeRoom(url, 2);
    track(...all);
    const res = await host.emit('room:settings', { categories: ['nope'] });
    expect(res).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
    await host.ok('room:settings', { gameMode: 'impostor', categories: ['food', 'animals'] });
    await waitFor(() => host.view!.settings.gameMode === 'impostor', 2000, 'settings');
    expect(host.view!.settings.categories).toEqual(['food', 'animals']);
    for (const c of all.slice(1)) await c.ok('player:ready', { ready: true });
    const start = await host.emit('game:start');
    expect(start).toMatchObject({ ok: false, error: { code: 'NOT_ENOUGH_PLAYERS' } });
  });
});
