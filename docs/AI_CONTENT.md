# AI content and impostor mode

Impostor mode (**AI 臥底**) gives every round fresh content generated on the server: a secret answer, a public question about it, and a category hint for the impostors.

## How a round plays

1. **Preparing** (`preparing`): the server takes the next item from the game's content deck. Content is generated before rounds begin, so this normally takes no time at all.
2. **Answering** (`answering`): the server picks the impostors. Crew players see the **secret answer**. Impostors see only the **category hint**. Everyone sees the **public question** and writes a short answer. Answers stay hidden until everyone has answered or time runs out.
3. **Voting** (`voting`): all answers are shown. Everyone discusses and votes for the player they think is an impostor. Votes can be changed until everyone has voted.
4. **Last chance** (`last_chance`): if the most-voted player is an impostor, they get one guess at the secret answer (30 seconds).
5. **Reveal** (`reveal`): the secret, the impostors, the votes and the points are shown.

| Outcome | Points |
|---|---|
| Crew player voted for an impostor | +3 each |
| Impostor was not the most-voted player (wrong person, or a tie) | +10 |
| Caught impostor guesses the secret | +8 |

Rules:

- Needs at least 3 players. Impostors are always a minority: 1 impostor with 3 or 4 players, up to 2 from 5 players (the `impostorCount` setting).
- Players picked as impostor less often so far are picked first, so with 4 players and 4 rounds everyone is impostor once.
- A crew player's answer may not contain the secret, an alternative, or two consecutive characters of the secret (`ANSWER_TOO_CLOSE`). Impostors' answers are not checked, because rejecting one would tell them they had found the secret.
- Players who join mid-round watch as spectators (no secret, no hint) and play from the next round.
- If an impostor leaves mid-round, the round ends without points (`impostor_left`). Below 3 players, the game ends.
- Roles are never published in the player list. The only places the secret appears before the reveal are crew players' own snapshots.

## Content generation architecture

```
game:start ──► ContentService.createDeck(rounds, categories)
                 │  plan categories (each selected category before repeats, never twice in a row)
                 │  AI request 1: 2 items (so round 1 starts quickly)
                 │  AI request 2: the rest of the game + 2 spares     (both in parallel)
                 ▼
               validate every item on the server ──► rejected items are counted and dropped
                 ▼
round start ─► deck.next(): AI item for the planned category
                 │  not ready after AI_WAIT_MS, AI failed, or nothing valid left
                 ▼
               fallback database (112 hand-written items, 8 per category)
```

Code: [`server/src/content/`](../server/src/content/)

| File | Role |
|---|---|
| `service.ts` | `ContentService` (server-wide recent-answer memory, circuit breaker, stats) and `ContentDeck` (one per game: batching, top-ups, waiting, fallback) |
| `anthropic.ts` | Claude generator: structured JSON output validated against a schema, low effort for low latency |
| `validate.ts` | Server-side validation of every item |
| `fallback.ts` | Fallback question database |
| `categories.ts` | Category prompt guidance and category planning |
| `types.ts` | `RoundContent`, `ContentGenerator` (interface for adding other providers) |

### Cost and API usage

- AI calls happen **per game, not per player or per round**: two requests when the game starts, plus an occasional top-up if items were rejected. All players in the room share the result.
- `game:start` is rate-limited per IP (20 per 10 minutes) to bound API spend.
- After 3 consecutive failures the AI is paused for 60 seconds and the fallback database is used.

### Validation (before any item can start a round)

| Check | Rejected when |
|---|---|
| Shape and category | Missing fields, unknown category, or not the requested category |
| Lengths | Answer > 12 characters, question outside 6–40, hint outside 2–12 |
| Traditional Chinese (Taiwan) | No Chinese characters, or any common Simplified-only character |
| Answerable question | Doesn't end with `？`, or is a yes/no question (嗎, 是不是, 會不會, 有沒有…) |
| **No leak to impostors** | Question or hint contains the answer, an alternative, or any two consecutive characters of the answer |
| Party-safe | Contains a blocklisted term (the prompt also forbids sensitive topics) |
| Not recently used | Answer or alternative was used recently on this server, or earlier in this game |
| Not repetitive | Question is ≥ 60 % similar (character bigrams) to one of the last 8 questions in the game |

Recently used answers are remembered server-wide (last 400) and, with a database, reloaded from revealed rounds when the server restarts.

### Adding a category

1. Add the id to `ContentCategory` in `shared/src/types.ts` and a label in `CONTENT_CATEGORIES` (`shared/src/constants.ts`).
2. Describe it for the model in `CATEGORY_GUIDE` (`server/src/content/categories.ts`).
3. Add at least 6 fallback entries in `server/src/content/fallback.ts`. The test suite checks that every entry passes validation.

### Adding another AI provider

Implement `ContentGenerator` (`generate(request, signal) → candidates[]`) and pass it to `new ContentService({ generator })` in `server/src/content/index.ts`. Every candidate still goes through the same validation.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | *(empty)* | Enables AI generation. Server-side only; never put it in a `VITE_*` variable. Without it, impostor mode uses the fallback database. |
| `AI_MODEL` | `claude-opus-5-5` | Claude model id |
| `AI_CONTENT` | `true` | `false` forces the fallback database even when a key is set |
| `AI_WAIT_MS` | `15000` | Longest a round waits for AI content before using the fallback |
| `AI_TIMEOUT_MS` | `30000` | Timeout for one AI request |

`GET /health` reports `content.ai` (the generator in use or `disabled`), whether it's currently available, and how many items were served from AI and from the fallback database.
