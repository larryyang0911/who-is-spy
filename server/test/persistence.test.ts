import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate';
import { PostgresPersistence } from '../src/db/postgres';
import { TestClient, byId, makeRoom, startServer, waitFor } from './helpers';

/**
 * Runs only when TEST_DATABASE_URL points to a disposable PostgreSQL database
 * (the schema is dropped and recreated). Example:
 *   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/guess_test npm test
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('PostgreSQL persistence', () => {
  let db: pg.Client;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query('drop schema public cascade; create schema public;');
    // Mimic Supabase: the public API roles can see the schema (and get default table grants).
    for (const role of ['anon', 'authenticated']) {
      const exists = (await db.query('select 1 from pg_roles where rolname = $1', [role])).rowCount;
      if (!exists) continue;
      await db.query(`grant usage on schema public to ${role}`);
      await db.query(`alter default privileges in schema public grant all on tables to ${role}`);
    }
    const ran = await migrate(url!);
    expect(ran.length).toBeGreaterThan(0);
    expect(await migrate(url!)).toEqual([]); // idempotent
  });

  afterAll(async () => {
    await db?.end();
  });

  it('records a full game, writes the secret only at reveal, and blocks public roles', async () => {
    const persistence = new PostgresPersistence(url!, false);
    await persistence.init();
    const { app, url: serverUrl } = await startServer({ persistence });
    const { host, all } = await makeRoom(serverUrl, 3);
    const profileClient = new TestClient(serverUrl);
    try {
      await host.ok('game:start');
      await waitFor(() => all.every((c) => c.view?.round?.phase === 'setting'), 3000, 'setting');
      const setter = byId(all, host.view!.round!.setterId);
      await setter.ok('answer:submit', { answer: '台北101', alternatives: ['Taipei 101'] });
      const guessers = all.filter((c) => c !== setter);
      await waitFor(() => guessers.every((c) => c.view?.round?.phase === 'asking'), 2000, 'asking');
      const qid = await guessers[0].ok<string>('question:submit', { kind: 'yesno', text: '是建築嗎？' });
      await setter.ok('question:reply', { questionId: qid, yesno: 'yes' });
      await guessers[0].ok('guess:submit', { text: '高雄85' });
      await guessers[0].ok('guess:submit', { text: 'taipei 101' });

      // Mid-round: secret must not be in the database yet.
      await persistence.flush();
      const mid = await db.query('select secret_answer from rounds');
      expect(mid.rows).toEqual([{ secret_answer: null }]);

      await guessers[1].ok('guess:submit', { text: '台北101' });
      await waitFor(() => host.view?.round?.phase === 'reveal', 2000, 'reveal');
      await persistence.flush();

      const round = (await db.query('select * from rounds')).rows[0];
      expect(round.secret_answer).toBe('台北101');
      expect(round.accepted_alternatives).toEqual(['Taipei 101']);
      expect(round.end_reason).toBe('all_correct');

      const counts = await db.query(`select
        (select count(*) from rooms)::int as rooms,
        (select count(*) from room_players)::int as players,
        (select count(*) from games)::int as games,
        (select count(*) from questions where reply_yesno = 'yes')::int as questions,
        (select count(*) from guesses)::int as guesses,
        (select count(*) from guesses where is_correct)::int as correct`);
      expect(counts.rows[0]).toEqual({ rooms: 1, players: 3, games: 1, questions: 1, guesses: 3, correct: 2 });

      const scores = await db.query('select reason, points from scores order by points desc, reason');
      expect(scores.rows).toEqual([
        { reason: 'first_correct', points: 10 },
        { reason: 'correct', points: 5 },
        { reason: 'setter_complete', points: 3 },
      ]);

      // DB-level duplicate scoring protection
      const { game_id, round_id, player_id } = (await db.query("select * from scores where reason = 'first_correct'")).rows[0];
      await db.query(
        `insert into scores (game_id, round_id, player_id, points, reason) values ($1,$2,$3,10,'first_correct')
         on conflict do nothing`,
        [game_id, round_id, player_id],
      );
      expect((await db.query('select count(*)::int as n from scores')).rows[0].n).toBe(3);

      // Supabase public API roles cannot read anything (RLS + revoked grants).
      for (const role of ['anon', 'authenticated']) {
        const exists = (await db.query('select 1 from pg_roles where rolname = $1', [role])).rowCount;
        if (!exists) continue;
        await db.query(`set role ${role}`);
        await expect(db.query('select secret_answer from rounds')).rejects.toThrow(/permission denied/);
        await expect(db.query('select * from guesses')).rejects.toThrow(/permission denied/);
        await db.query('reset role');
      }

      // A profile id is upserted into users
      await profileClient.connected();
      await profileClient.ok('room:join', {
        code: host.view!.code,
        name: 'Profiled',
        avatar: 'cat',
        profileId: '11111111-1111-4111-8111-111111111111',
      });
      await persistence.flush();
      const users = await db.query('select display_name from users');
      expect(users.rows).toEqual([{ display_name: 'Profiled' }]);
      expect(persistence.failureCount).toBe(0);
    } finally {
      profileClient.close();
      for (const c of all) c.close();
      await app.close();
    }
  });

  it('records impostor rounds with their generated content and reloads recent answers', async () => {
    const persistence = new PostgresPersistence(url!, false);
    await persistence.init();
    const { app, url: serverUrl } = await startServer({ persistence });
    const { host, all } = await makeRoom(serverUrl, 3, { gameMode: 'impostor', impostorRounds: 3 });
    try {
      await host.ok('game:start');
      await waitFor(() => all.every((c) => c.view?.round?.phase === 'answering'), 3000, 'answering');
      const imp = all.find((c) => c.view!.round!.impostor!.myRole === 'impostor')!;
      const crew = all.filter((c) => c !== imp);
      const secret = crew[0].view!.round!.impostor!.secret!;
      for (const c of all) await c.ok('impostor:answer', { text: '還不錯' });
      await waitFor(() => host.view?.round?.phase === 'voting', 2000, 'voting');
      await persistence.flush();
      const mid = await db.query("select secret_answer, public_question from rounds where game_mode = 'impostor'");
      expect(mid.rows).toEqual([]); // nothing about the content is stored before the reveal

      for (const c of crew) await c.ok('impostor:vote', { targetId: imp.id });
      await imp.ok('impostor:vote', { targetId: crew[0].id });
      await waitFor(() => imp.view?.round?.phase === 'last_chance', 2000, 'last chance');
      await imp.ok('impostor:guess', { text: '不知道' });
      await waitFor(() => host.view?.round?.phase === 'reveal', 2000, 'reveal');
      await persistence.flush();

      const round = (await db.query("select * from rounds where game_mode = 'impostor'")).rows[0];
      expect(round.secret_answer).toBe(secret);
      expect(round.setter_player_id).toBeNull();
      expect(round.end_reason).toBe('voted');
      expect(round.content_source).toBe('fallback');
      expect(round.public_question).toMatch(/？$/);
      expect(round.impostor_player_ids).toEqual([imp.id]);
      const scores = await db.query(`select reason, count(*)::int as n from scores
        where round_id = $1 group by reason`, [round.id]);
      expect(scores.rows).toEqual([{ reason: 'correct_vote', n: 2 }]);
      expect(await persistence.loadRecentAnswers(10)).toEqual([secret]);
      expect(persistence.failureCount).toBe(0);
    } finally {
      for (const c of all) c.close();
      await app.close();
    }
  });
});
