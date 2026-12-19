import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

/**
 * Applies supabase/migrations/*.sql in filename order, recording each in `schema_migrations`.
 * Usage: DATABASE_URL=postgres://... npm run db:migrate
 * (On Supabase you can alternatively paste the SQL into the SQL editor or use `supabase db push`.)
 */
export async function migrate(connectionString: string, ssl = false, dir?: string) {
  const migrationsDir =
    dir ?? process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
  const client = new pg.Client({ connectionString, ssl: ssl ? { rejectUnauthorized: false } : undefined });
  await client.connect();
  try {
    await client.query(`create table if not exists schema_migrations (
      name text primary key, applied_at timestamptz not null default now())`);
    await client.query('alter table schema_migrations enable row level security');
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    const applied = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));
    const ran: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
        ran.push(file);
      } catch (err) {
        await client.query('rollback');
        throw new Error(`migration ${file} failed: ${(err as Error).message}`);
      }
    }
    return ran;
  } finally {
    await client.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. See .env.example.');
    process.exit(1);
  }
  migrate(url, process.env.DATABASE_SSL === 'true')
    .then((ran) => {
      console.log(ran.length ? `applied: ${ran.join(', ')}` : 'database is up to date');
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
