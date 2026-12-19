# AI content and the 誰是臥底 rules

Every game (局) gets a fresh **word pair** generated on the server: a civilian word and a very similar spy word (for example 芒果冰／雪花冰, 捷運／輕軌, 醫生／護理師).

## How a game plays

1. **Preparing** (`preparing`): the server takes the next pair from the room's content deck. Pairs are generated before games begin, so this normally takes no time at all. Either word of the pair can become the spy word (picked at random).
2. **Dealing**: the server picks the spies. Civilians receive the civilian word, spies the spy word. **Nobody is told which word they hold or whether they are a spy**: every player's snapshot has `myRole: 'player'` and only their own `myWord`.
3. **Describing** (`answering`): every living player writes one sentence about their word. Descriptions stay hidden until everyone has described or time runs out.
4. **Voting** (`voting`): all descriptions are shown. Living players vote for the player to send out. Votes can be changed until everyone has voted.
5. **Eliminated** (`eliminated`, 6 seconds): the single most-voted player is out (a tie sends nobody out). **Their role is not revealed.** An eliminated player can no longer describe or vote, and just watches.
6. The next turn starts at step 3, until a side wins:
   - all spies are out → **civilians win** (`civilians_win`);
   - spies ≥ living civilians → **spies win** (`spies_win`);
   - the turn limit (one turn per participant) runs out, e.g. through endless ties → spies win.
7. **Reveal** (`reveal`): both words, every role, every turn's descriptions and votes, and the points are shown. Then the next game starts with a new pair.

### Scoring

All points are credited **when the game ends**, so the scoreboard never gives a role away mid-game.

| Event | Points |
|---|---|
| Each civilian voted out during the game | +2 to every spy |
| Spies win | +5 to every spy |
| Civilians win | +3 to every civilian (including eliminated ones) |
| Each vote a civilian cast for a spy | +1 to that civilian |

Values live in `IMPOSTOR_SCORING` (`shared/src/constants.ts`).

### Rules

- Needs at least 3 players. Spies are always a minority: 1 spy with 3 or 4 players, up to 2 from 5 players (the `impostorCount` setting).
- Players picked as spy less often so far are picked first, so with 4 players and 4 games everyone is a spy once.
- A description may not contain the player's own word or two consecutive characters of it (`ANSWER_TOO_CLOSE`). The check is the same for spies and civilians, so the error never hints at a role.
- Players who join mid-game watch as spectators (no word) and play from the next game.
- A player who leaves mid-game is out without a vote (role still hidden). This can decide the game. Below 3 players, the whole session ends.
- Roles are never published in the player list. Before the reveal, a word appears only in its holders' own snapshots, and no notification contains either word.

## Content generation architecture

```
game:start ──► ContentService.createDeck(games, categories)
                 │  plan categories (each selected category before repeats, never twice in a row)
                 │  AI request 1: 2 pairs (so game 1 starts quickly)
                 │  AI request 2: the remaining games + 2 spares     (both in parallel)
                 ▼
               validate every pair on the server ──► rejected pairs are counted and dropped
                 ▼
game start ──► deck.next(): AI pair for the planned category
                 │  not ready after AI_WAIT_MS, AI failed, or nothing valid left
                 ▼
               fallback database (112 hand-written pairs, 8 per category)
```

Code: [`server/src/content/`](../server/src/content/)

| File | Role |
|---|---|
| `service.ts` | `ContentService` (server-wide recent-word memory, circuit breaker, stats) and `ContentDeck` (one per room session: batching, top-ups, waiting, fallback) |
| `anthropic.ts` | Claude generator: structured JSON output validated against a schema, low effort for low latency |
| `validate.ts` | Server-side validation of every pair, and `leaksWord` for descriptions |
| `fallback.ts` | Fallback database of word pairs |
| `categories.ts` | Category prompt guidance and category planning |
| `types.ts` | `RoundContent`, `ContentGenerator` (interface for adding other providers) |

### Cost and API usage

- AI calls happen **per room session, not per player or per game**: two requests when the host presses start, plus an occasional top-up if pairs were rejected. All players in the room share the result.
- `game:start` is rate-limited per IP (20 per 10 minutes) to bound API spend.
- After 3 consecutive failures the AI is paused for 60 seconds and the fallback database is used.

### Validation (before any pair can start a game)

| Check | Rejected when |
|---|---|
| Shape and category | Missing fields, unknown category, or not the requested category |
| Lengths | A word outside 1–8 characters (after stripping quotes and spaces) |
| Traditional Chinese (Taiwan) | Anything but Chinese characters, or any common Simplified-only character |
| A real pair | Both words are the same, or one contains the other (冰／芒果冰 would give the game away) |
| Party-safe | Contains a blocklisted term (the prompt also forbids sensitive topics) |
| Not recently used | Either word was used recently on this server, or earlier in this room |

Recently used words are remembered server-wide (last 400 pairs) and, with a database, reloaded from revealed games when the server restarts.

### Adding a category

1. Add the id to `ContentCategory` in `shared/src/types.ts` and a label in `CONTENT_CATEGORIES` (`shared/src/constants.ts`).
2. Describe it for the model in `CATEGORY_GUIDE` (`server/src/content/categories.ts`).
3. Add at least 6 fallback pairs in `server/src/content/fallback.ts`. The test suite checks that every pair passes validation and that no word is used twice.

### Adding another AI provider

Implement `ContentGenerator` (`generate(request, signal) → candidates[]`) and pass it to `new ContentService({ generator })` in `server/src/content/index.ts`. Every candidate still goes through the same validation.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | *(empty)* | Enables AI generation. Server-side only; never put it in a `VITE_*` variable. Without it, the fallback database is used. |
| `AI_MODEL` | `claude-opus-5-5` | Claude model id |
| `AI_CONTENT` | `true` | `false` forces the fallback database even when a key is set |
| `AI_WAIT_MS` | `15000` | Longest a game waits for an AI pair before using the fallback |
| `AI_TIMEOUT_MS` | `30000` | Timeout for one AI request |

`GET /health` reports `content.ai` (the generator in use or `disabled`), whether it's currently available, and how many pairs were served from AI and from the fallback database.
