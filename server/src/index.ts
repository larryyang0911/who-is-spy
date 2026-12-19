import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { NoopPersistence, type Persistence } from './db/persistence';
import { PostgresPersistence } from './db/postgres';
import { contentServiceFromEnv } from './content';
import { log } from './log';

async function main() {
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? '0.0.0.0';

  let persistence: Persistence = new NoopPersistence();
  if (process.env.DATABASE_URL) {
    const pgp = new PostgresPersistence(process.env.DATABASE_URL, process.env.DATABASE_SSL === 'true');
    try {
      await pgp.init();
      persistence = pgp;
      log.info('persistence: PostgreSQL connected');
    } catch (err) {
      log.error('persistence: could not connect to DATABASE_URL — running without a database.', (err as Error).message);
      await pgp.close().catch(() => {});
    }
  } else {
    log.warn('persistence: DATABASE_URL not set — game history will not be saved (gameplay works normally).');
  }

  // AI content generation runs here, server-side: the API key is never sent to clients.
  const content = contentServiceFromEnv();
  if (persistence.enabled) {
    try {
      content.seedRecent(await persistence.loadRecentAnswers(300));
    } catch (err) {
      log.warn('content: could not load recent answers', (err as Error).message);
    }
  }

  const serveClient = process.env.SERVE_CLIENT !== 'false';
  const clientDir = serveClient
    ? process.env.CLIENT_DIR ?? fileURLToPath(new URL('../../client/dist', import.meta.url))
    : null;

  const corsOrigins = (process.env.CLIENT_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!corsOrigins.length) log.warn('CLIENT_ORIGIN not set — accepting socket connections from any origin.');

  const app = createApp({
    persistence,
    content,
    // This site is the standalone 誰是臥底 game: every room plays impostor mode.
    lockedMode: 'impostor',
    clientDir,
    corsOrigins,
    trustProxy: process.env.TRUST_PROXY === 'true',
    rateLimit: process.env.RATE_LIMIT !== 'false',
  });
  const actual = await app.listen(port, host);
  log.info(`誰是臥底 server listening on http://${host}:${actual}`);

  const shutdown = async (signal: string) => {
    log.info(`${signal} received, shutting down`);
    await app.close().catch((e) => log.error(e));
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  log.error(err);
  process.exit(1);
});
