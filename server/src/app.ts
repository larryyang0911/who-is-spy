import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { NoopPersistence, type Persistence } from './db/persistence';
import { ContentService } from './content';
import { RoomManager } from './game/manager';
import type { RoomTiming } from './game/room';
import type { GameMode } from '@shared/types';
import { SocketLayer } from './socket';
import { log } from './log';

export interface AppOptions {
  persistence?: Persistence;
  timing?: Partial<RoomTiming>;
  /** Comma separated list of allowed browser origins. Empty = allow any (development). */
  corsOrigins?: string[];
  /** Absolute path to the built client (client/dist). Served with SPA fallback if it exists. */
  clientDir?: string | null;
  trustProxy?: boolean;
  rateLimit?: boolean;
  /** AI content source for impostor mode. Defaults to the fallback database only. */
  content?: ContentService;
  /** Force every room into one game mode (the standalone 誰是臥底 site passes 'impostor'). */
  lockedMode?: GameMode;
}

export interface App {
  http: HttpServer;
  io: Server;
  layer: SocketLayer;
  listen(port: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

export function createApp(opts: AppOptions = {}): App {
  const persistence = opts.persistence ?? new NoopPersistence();
  const content = opts.content ?? new ContentService();
  const app = express();
  app.disable('x-powered-by');
  if (opts.trustProxy) app.set('trust proxy', true);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  const http = createServer(app);
  const origins = opts.corsOrigins?.filter(Boolean) ?? [];
  const io = new Server(http, {
    cors: { origin: origins.length ? origins : true, methods: ['GET', 'POST'] },
    maxHttpBufferSize: 16 * 1024, // game payloads are tiny
    pingInterval: 10_000,
    pingTimeout: 8_000,
    connectionStateRecovery: undefined,
  });

  const layer = new SocketLayer(io, (hooks) => new RoomManager(persistence, hooks, opts.timing, content, opts.lockedMode), {
    trustProxy: !!opts.trustProxy,
    rateLimit: opts.rateLimit ?? true,
  });

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      game: opts.lockedMode ?? 'all',
      rooms: layer.manager.rooms.size,
      persistence: persistence.enabled ? 'postgres' : 'disabled',
      content: {
        ai: content.stats.generator ?? 'disabled',
        aiAvailable: content.aiAvailable(),
        served: content.stats.served,
      },
      time: Date.now(),
    });
  });

  if (opts.clientDir && existsSync(path.join(opts.clientDir, 'index.html'))) {
    const dir = opts.clientDir;
    app.use(
      '/assets',
      express.static(path.join(dir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }),
    );
    app.use(express.static(dir, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/socket.io')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dir, 'index.html'));
    });
    log.info(`serving client from ${dir}`);
  }

  return {
    http,
    io,
    layer,
    listen(port, host) {
      return new Promise((resolve) => {
        http.listen(port, host, () => {
          const addr = http.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      });
    },
    async close() {
      layer.stop();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await persistence.close();
    },
  };
}
