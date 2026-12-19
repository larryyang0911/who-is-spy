import pg from 'pg';
import type { Persistence } from './persistence';
import { log } from '../log';

type Q = { text: string; values: unknown[] };

const d = (ms: number) => new Date(ms);

/**
 * PostgreSQL / Supabase persistence.
 * Writes are queued and executed strictly in order (foreign keys depend on it),
 * never blocking gameplay. Failures are logged and skipped.
 */
export class PostgresPersistence implements Persistence {
  readonly enabled = true;
  private readonly pool: pg.Pool;
  private chain: Promise<void> = Promise.resolve();
  private failures = 0;

  constructor(connectionString: string, ssl: boolean) {
    this.pool = new pg.Pool({
      connectionString,
      max: 5,
      ssl: ssl ? { rejectUnauthorized: false } : undefined,
      idleTimeoutMillis: 30_000,
    });
    this.pool.on('error', (err) => log.error('pg pool error', err.message));
  }

  /** Verify connectivity and close rooms left open by a previous process (state is in-memory). */
  async init(): Promise<void> {
    await this.pool.query('select 1');
    const res = await this.pool.query(
      `update rooms set status = 'closed', closed_at = now() where status <> 'closed'`,
    );
    if (res.rowCount) log.info(`closed ${res.rowCount} stale room(s) from a previous run`);
  }

  get failureCount() {
    return this.failures;
  }

  private enqueue(...queries: Q[]) {
    this.chain = this.chain.then(async () => {
      for (const q of queries) {
        try {
          await this.pool.query(q.text, q.values);
        } catch (err) {
          this.failures++;
          log.error('db write failed:', (err as Error).message, '|', q.text.split('\n')[0]);
        }
      }
    });
  }

  roomCreated(r: Parameters<Persistence['roomCreated']>[0]) {
    this.enqueue({
      text: 'insert into rooms (id, code, status, settings, created_at) values ($1, $2, $3, $4, $5)',
      values: [r.id, r.code, 'lobby', JSON.stringify(r.settings), d(r.createdAt)],
    });
  }

  playerJoined(p: Parameters<Persistence['playerJoined']>[0]) {
    const queries: Q[] = [];
    if (p.profileId) {
      queries.push({
        text: `insert into users (id, display_name, avatar) values ($1, $2, $3)
               on conflict (id) do update set display_name = excluded.display_name,
                 avatar = excluded.avatar, last_seen_at = now()`,
        values: [p.profileId, p.name, p.avatar],
      });
    }
    queries.push({
      text: `insert into room_players (id, room_id, user_id, display_name, avatar, is_host, joined_at)
             values ($1, $2, $3, $4, $5, $6, $7)`,
      values: [p.id, p.roomId, p.profileId, p.name, p.avatar, p.isHost, d(p.joinedAt)],
    });
    this.enqueue(...queries);
  }

  playerUpdated(p: Parameters<Persistence['playerUpdated']>[0]) {
    const sets: string[] = [];
    const values: unknown[] = [p.id];
    const add = (col: string, v: unknown) => {
      values.push(v);
      sets.push(`${col} = $${values.length}`);
    };
    if (p.name !== undefined) add('display_name', p.name);
    if (p.avatar !== undefined) add('avatar', p.avatar);
    if (p.isHost !== undefined) add('is_host', p.isHost);
    if (p.leftAt !== undefined) add('left_at', d(p.leftAt));
    if (!sets.length) return;
    this.enqueue({ text: `update room_players set ${sets.join(', ')} where id = $1`, values });
  }

  roomSettingsUpdated(r: Parameters<Persistence['roomSettingsUpdated']>[0]) {
    this.enqueue({ text: 'update rooms set settings = $2 where id = $1', values: [r.id, JSON.stringify(r.settings)] });
  }

  roomStatus(r: Parameters<Persistence['roomStatus']>[0]) {
    this.enqueue({
      text: `update rooms set status = $2, closed_at = case when $2 = 'closed' then now() else closed_at end where id = $1`,
      values: [r.id, r.status],
    });
  }

  gameStarted(g: Parameters<Persistence['gameStarted']>[0]) {
    this.enqueue({
      text: 'insert into games (id, room_id, settings, total_rounds, started_at) values ($1, $2, $3, $4, $5)',
      values: [g.id, g.roomId, JSON.stringify(g.settings), g.totalRounds, d(g.startedAt)],
    });
  }

  roundStarted(r: Parameters<Persistence['roundStarted']>[0]) {
    this.enqueue({
      text: 'insert into rounds (id, game_id, round_index, setter_player_id, started_at) values ($1, $2, $3, $4, $5)',
      values: [r.id, r.gameId, r.index, r.setterPlayerId, d(r.startedAt)],
    });
  }

  questionAsked({ roundId, question: q }: Parameters<Persistence['questionAsked']>[0]) {
    this.enqueue({
      text: `insert into questions (id, round_id, asker_player_id, kind, question_text, asked_at)
             values ($1, $2, $3, $4, $5, $6)`,
      values: [q.id, roundId, q.askerId, q.kind, q.text, d(q.askedAt)],
    });
  }

  questionReplied(q: Parameters<Persistence['questionReplied']>[0]) {
    this.enqueue({
      text: 'update questions set reply_yesno = $2, reply_text = $3, replied_at = $4 where id = $1',
      values: [q.id, q.yesno ?? null, q.text ?? null, d(q.repliedAt)],
    });
  }

  guessMade(g: Parameters<Persistence['guessMade']>[0]) {
    this.enqueue({
      text: `insert into guesses (id, round_id, player_id, guess_text, is_correct, points, created_at)
             values ($1, $2, $3, $4, $5, $6, $7)`,
      values: [g.id, g.roundId, g.playerId, g.text, g.correct, g.points, d(g.at)],
    });
  }

  roundEnded(r: Parameters<Persistence['roundEnded']>[0]) {
    if (r.impostor) {
      const i = r.impostor;
      this.enqueue({
        text: `update rounds set secret_answer = $2, accepted_alternatives = $3, end_reason = $4, ended_at = $5,
               game_mode = 'impostor', category = $6, content_source = $7, impostor_player_ids = $8
               where id = $1`,
        values: [r.id, r.answer, r.alternatives, r.endReason, d(r.endedAt), i.category, i.source, i.impostorIds],
      });
      return;
    }
    this.enqueue({
      text: `update rounds set secret_answer = $2, accepted_alternatives = $3, end_reason = $4, ended_at = $5
             where id = $1`,
      values: [r.id, r.answer, r.alternatives, r.endReason, d(r.endedAt)],
    });
  }

  async loadRecentAnswers(limit: number): Promise<string[]> {
    const res = await this.pool.query(
      `select secret_answer, accepted_alternatives from rounds
       where game_mode = 'impostor' and secret_answer is not null
       order by ended_at desc nulls last limit $1`,
      [limit],
    );
    // Civilian word, then the spy word(s), oldest game first.
    return res.rows
      .reverse()
      .flatMap((row) => [row.secret_answer as string, ...((row.accepted_alternatives as string[] | null) ?? [])]);
  }

  scoreAwarded(s: Parameters<Persistence['scoreAwarded']>[0]) {
    this.enqueue({
      text: `insert into scores (game_id, round_id, player_id, points, reason, created_at)
             values ($1, $2, $3, $4, $5, $6) on conflict (round_id, player_id, reason) do nothing`,
      values: [s.gameId, s.roundId, s.playerId, s.points, s.reason, d(s.at)],
    });
  }

  gameEnded(g: Parameters<Persistence['gameEnded']>[0]) {
    this.enqueue({
      text: `update games set status = 'finished', ended_at = $2, final_standings = $3 where id = $1`,
      values: [g.id, d(g.endedAt), JSON.stringify(g.standings)],
    });
  }

  flush(): Promise<void> {
    return this.chain;
  }

  async close() {
    await this.flush();
    await this.pool.end();
  }
}
