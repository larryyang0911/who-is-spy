# Deployment

誰是臥底 has two parts:

- **Game server** (`server/`): Node.js + Socket.IO. It holds live game state in memory and needs a host that keeps a long-running process with WebSockets (Render, Railway, Fly.io, a VPS, Docker). **Vercel cannot host the game server**, because serverless functions can't keep WebSocket connections open.
- **Web client** (`client/`): static files. The game server can serve them itself, or you can host them on Vercel.

Pick one of the two setups below.

> Nothing here has been deployed for you. Every option needs accounts that only you can create. The steps below are complete; follow them in order.

---

## Option A — one service (simplest, recommended)

The server serves the client from the same URL, so you don't need CORS or `VITE_SERVER_URL`.

### Render (via the included `render.yaml`)

1. Push this project to a GitHub repository.
2. In Render: **New → Blueprint**, then pick the repository. Render reads `render.yaml`.
3. When prompted, leave `CLIENT_ORIGIN` empty, and set `DATABASE_URL` if you want history saved (see Supabase below).
4. Deploy. Open `https://<your-service>.onrender.com`, which is the game.

`render.yaml` uses the **Free** plan so you can try it at no cost. It sleeps after about 15 minutes with no visitors, so the first visit afterwards takes about a minute. Switch to **Starter** in the Render dashboard for an always-on server.

### Docker (any host: Fly.io, Railway, a VPS…)

```bash
docker build -t who-is-spy .
docker run -p 3001:3001 \
  -e TRUST_PROXY=true \
  -e DATABASE_URL="postgresql://…" -e DATABASE_SSL=true \
  who-is-spy
```

### Plain Node

```bash
npm ci
npm run build
PORT=3001 npm start          # serves http://<host>:3001
```

---

## Option B — Vercel (client) + Render (server)

1. **Server on Render**: same as Option A, but set:
   - `SERVE_CLIENT=false`
   - `CLIENT_ORIGIN=https://<your-project>.vercel.app` (comma-separate several origins, e.g. a custom domain)
2. **Client on Vercel**:
   - Import the repository. Set **Root Directory** to `client`.
   - Framework preset: **Vite**. Build command `npm run build`, output directory `dist`.
   - Environment variable: `VITE_SERVER_URL=https://<your-service>.onrender.com`
   - `client/vercel.json` already rewrites routes such as `/room/ABCD` and `/join/ABCD` to the app.
   - The client imports `../shared`. Vercel includes files outside the root directory by default ("Include source files outside of the Root Directory" is on), so leave that setting enabled.
3. Open the Vercel URL. The browser connects to the Render server over WebSocket (`wss://`).

---

## Supabase (optional: game history)

Gameplay works without a database. With one, every room, game, round, question, guess and score is recorded.

1. Create a project at supabase.com.
2. Apply the schema, either:
   - **SQL editor**: paste `supabase/migrations/20261219000000_init.sql` and run it, or
   - **From your machine**: `DATABASE_URL="postgresql://…" npm run db:migrate` (tracks applied files in `schema_migrations`), or
   - **Supabase CLI**: `supabase link` then `supabase db push`.
3. Get the connection string: **Project Settings → Database → Connection string → URI**. Use the *Session pooler* string if your host has no IPv6. Put it in the server's `DATABASE_URL`, and set `DATABASE_SSL=true`.

### Security model

- Only the game server talks to the database, using the connection string, which is a server-side secret. The client never gets any database URL or key.
- The migration enables **Row Level Security on every table with no policies**, and revokes all privileges from Supabase's `anon` and `authenticated` roles. Even with your project's public anon key, nothing can be read or written through the Supabase REST API. This is checked in `server/test/persistence.test.ts`.
- Secret answers are written to `rounds.secret_answer` **only when the round is revealed**. The test also checks this.
- The server keeps working if the database is unreachable at startup. It logs the problem and runs without history.

---

## Environment variables

### Server (`server/.env` locally, or your host's dashboard)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | Listen port |
| `HOST` | `0.0.0.0` | Listen address |
| `CLIENT_ORIGIN` | *(empty = any)* | Allowed browser origins for sockets. **Set this in production** when using Option B. |
| `DATABASE_URL` | *(empty)* | PostgreSQL / Supabase connection string (optional) |
| `DATABASE_SSL` | `false` | `true` for Supabase / hosted Postgres |
| `TRUST_PROXY` | `false` | `true` behind Render, Fly or Nginx, so rate limits see real client IPs |
| `SERVE_CLIENT` | `true` | Serve `client/dist` from the server |
| `RATE_LIMIT` | `true` | Per-connection and per-IP limits |
| `LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error` / `silent` |
| `ANTHROPIC_API_KEY` | *(empty)* | Enables AI-generated rounds in impostor mode. **Server only.** Without it, impostor mode uses the built-in question database. |
| `AI_MODEL` | `claude-opus-5-5` | Claude model for content generation |
| `AI_CONTENT` | `true` | `false` disables AI generation even with a key |
| `AI_WAIT_MS` / `AI_TIMEOUT_MS` | `15000` / `30000` | How long a round waits for AI content / how long one request may take. See [AI_CONTENT.md](AI_CONTENT.md). |

### Client (`client/.env.local`, or Vercel)

| Variable | Purpose |
|---|---|
| `VITE_SERVER_URL` | Game server URL when the client is hosted separately (Option B). Leave empty otherwise. |

Never put secrets in `VITE_*` variables. They are compiled into public JavaScript.

---

## Scaling note

Live game state is held in the server's memory, which keeps the game fast and simple. Run **a single instance** of the game server. One small instance handles hundreds of concurrent rooms. Running several instances would need sticky sessions plus a shared state store (for example Redis with the Socket.IO Redis adapter). That isn't implemented.

## Checklist after deploying

- [ ] `GET /health` returns `{"ok":true, "persistence": "postgres" | "disabled"}`
- [ ] Open the site on an iPhone, create a room, then join from another device using the code or invite link
- [ ] Play one round. If using Supabase, check that rows appear in `games` / `rounds`
- [ ] (Option B) `CLIENT_ORIGIN` is set to the exact client origin
