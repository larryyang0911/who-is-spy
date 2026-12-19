# Socket.IO Event Reference

All TypeScript types live in [`shared/src/types.ts`](../shared/src/types.ts). Validation schemas live in [`server/src/schemas.ts`](../server/src/schemas.ts).

## Conventions

- **Client → server** events are *acknowledged*. Pass a callback as the last argument. It receives an `Ack<T>`:
  ```ts
  type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
  ```
  `message` is user-facing Traditional Chinese. `code` is stable and meant for programs.
- **State is pushed, not pulled.** After every change, the server sends each player their own `room:update` snapshot (`RoomView`). Clients render only from that snapshot. Every other server → client event is a *notification* for toasts, sounds and animations.
- **Secrets never leave the server.** The secret answer appears only in the setter's own `RoomView.round.mySecret`, until the round is revealed. The text of a correct guess is replaced with `null` in the shared guess feed. In impostor mode (誰是臥底) each player receives only their own word in `RoomView.round.impostor.myWord`, never the other word and never whether they are a spy; spectators receive no word. Both words and all roles are sent only in the `reveal` summary.
- Every payload is validated with zod. Every text field is sanitized (control/bidi characters stripped, whitespace collapsed, length capped).
- Rate limits are per connection and, for room entry, per IP. When one is hit you get `RATE_LIMITED`.

## Client → Server

| Event | Payload | Ack `data` | Who / when |
|---|---|---|---|
| `room:create` | `{ name, avatar, profileId?, settings?: Partial<RoomSettings> }` | `JoinResult` `{ room: RoomView, session: { playerId, token, code } }` | Anyone. Creator becomes host. |
| `room:join` | `{ code, name, avatar, profileId? }` | `JoinResult` | Lobby, playing (late join) or finished rooms that aren't full. Code is case-insensitive. |
| `player:reconnect` | `{ code, playerId, token }` | `JoinResult` | Restores a session after reload or network loss. The newest connection replaces older ones. |
| `room:leave` | `{}` | `null` | Removes you from the room. |
| `player:profile` | `{ name?, avatar? }` | `null` | Name: outside a running game. Avatar: any time. |
| `player:ready` | `{ ready: boolean }` | `null` | Lobby only. |
| `room:settings` | `Partial<RoomSettings>` | `null` | Host, lobby only. Values are clamped. Resets other players' ready state. |
| `game:start` | `{}` | `null` | Host, lobby, ≥ 2 players (≥ 3 in impostor mode), all non-hosts ready. Rate-limited per IP. |
| `answer:submit` | `{ answer, alternatives?: string[] }` | `null` | Current Question Setter, `setting` phase. |
| `question:submit` | `{ kind: 'yesno' \| 'open', text }` | `questionId: string` | Guessers, `asking` phase. Kind must be allowed by `questionMode`. Max 3 unanswered questions per player. |
| `question:reply` | `{ questionId, yesno?: 'yes' \| 'no' \| 'unsure', text? }` | `null` | Setter, `asking` phase. Yes/no questions require `yesno`. Open questions need `text` or `yesno`. Once only per question. |
| `guess:submit` | `{ text }` | `GuessResult` `{ correct, points }` | Guessers, `asking` phase. See guessing rules below. |
| `impostor:answer` | `{ text }` | `null` | Impostor mode, living participants, `answering` phase (the description of your word). Can be resubmitted to change it. A description containing your own word gets `ANSWER_TOO_CLOSE`; eliminated players get `NOT_ALIVE`. |
| `impostor:vote` | `{ targetId }` | `null` | Impostor mode, living participants, `voting` phase. Target must be alive and not yourself. Can be changed until everyone has voted. |
| `round:next` | `{}` | `null` | Host, `reveal` phase. Skips the results countdown. |
| `game:restart` | `{}` | `null` | Host, finished room. Returns to the lobby with scores reset. |
| `time:sync` | *(callback only)* | `number` (server epoch ms) | Clock-offset estimation for timers. |

### Guessing rules (server-side)

1. Normalization: NFKC (full-width → half-width), lower-case, strip all whitespace, punctuation and symbols. So `" Taipei-101！"` equals `"taipei101"`.
2. A guess is correct if it matches the answer or any accepted alternative.
3. First correct guess: **+10**. Later correct guesses: **+5**. When the round completes (all correct / first correct / timeout), the setter gets **+3**.
4. Once you've guessed correctly, further guesses return `ALREADY_CORRECT`, so you can't score twice. Repeating a wrong guess (after normalization) returns `DUPLICATE_GUESS` and doesn't use up a guess.
5. `maxGuesses > 0` limits guesses per player per round (`NO_GUESSES_LEFT`).
6. Guesses are handled one at a time on the server, so with simultaneous correct guesses exactly one gets +10.
7. As a second safeguard, the database has unique constraints on `scores (round_id, player_id, reason)` and on one correct guess per player per round.

## Server → Client

| Event | Payload | Meaning |
|---|---|---|
| `room:update` | `RoomView` | Authoritative per-player snapshot. Always replace local state with it. |
| `player:joined` | `{ playerId, name }` | Someone joined (late joiners get one setter turn at the end of the rotation). |
| `player:left` | `{ playerId, name }` | Someone left or was removed after a long disconnect. |
| `player:disconnect` | `{ playerId, name }` | Someone's connection dropped (they may come back). |
| `player:reconnect` | `{ playerId, name }` | They came back. |
| `room:host` | `{ playerId, name }` | Host rights moved (host left, or was offline > 20 s). |
| `room:settings` | `{ settings }` | Host changed settings. |
| `room:closed` | `{ code }` | Room no longer exists. |
| `session:replaced` | `{}` | The same player connected from another tab or device. This connection is closed. |
| `game:start` | `{ totalRounds, order }` | Game started. `order` is the setter rotation. |
| `game:update` | `{ phase, roundIndex, phaseEndsAt }` | Phase transition (`setting` / `asking` / `reveal`, or `null` = back to lobby). |
| `round:start` | `{ index, total, setterId, setterName, phaseEndsAt }` | Setter submitted the answer. Asking and guessing are open. |
| `question:submit` | `{ question: QuestionItem }` | New question. |
| `question:reply` | `{ question: QuestionItem }` | Setter replied. |
| `guess:result` | `{ playerId, name, correct, points, first }` | A guess was judged. **Contains no guess text.** |
| `score:update` | `{ scores: { playerId, score }[] }` | Live scores. |
| `round:end` | `{ summary: RoundSummary }` | Round over. The answer is revealed here. |
| `game:end` | `{ standings: Standing[] }` | Final leaderboard (ties share a rank). |
| `impostor:answered` | `{ playerId }` | Impostor mode: someone described their word (no text). |
| `impostor:voted` | `{ playerId }` | Impostor mode: someone voted (not for whom). |
| `impostor:eliminated` | `{ playerId \| null, name \| null }` | Impostor mode: the votes were counted. `playerId` is the player voted out, or `null` on a tie. **Says nothing about their role.** |

In impostor mode, `round:start` has an empty `setterId` and `game:start` has an empty `order`. Each `round` is one game (局) of several turns: `preparing` → (`answering` → `voting` → `eliminated`)× → `reveal`. `round:end` reasons are `civilians_win`, `spies_win` or `not_enough_players`. See [AI_CONTENT.md](AI_CONTENT.md).

## Round state machine

```
lobby ──game:start──► setting ──answer:submit──► asking ──(all correct | first correct | timer)──► reveal ──(12 s | round:next)──► setting (next setter) … ► finished
             ▲            │ timer / setter offline 30 s                 │ setter left / offline 30 s
             │            └──────────────────────────► reveal ◄────────┘
             └──────────────── game:restart ◄────────────────────────────────────────────── finished
```

Invalid transitions are rejected with `WRONG_PHASE`, `NOT_PLAYING`, `NOT_IN_LOBBY` and similar codes. A round can never end twice.

## Error codes

`ROOM_NOT_FOUND`, `ROOM_FULL`, `NOT_IN_ROOM`, `BAD_SESSION`, `NOT_HOST`, `NOT_IN_LOBBY`, `NOT_PLAYING`, `NOT_ENOUGH_PLAYERS`, `NOT_ALL_READY`, `WRONG_PHASE`, `NOT_SETTER`, `SETTER_CANNOT`, `MODE_NOT_ALLOWED`, `EMPTY_TEXT`, `INVALID_ANSWER`, `QUESTION_NOT_FOUND`, `ALREADY_REPLIED`, `TOO_MANY_PENDING`, `ROUND_LIMIT`, `ALREADY_CORRECT`, `DUPLICATE_GUESS`, `NO_GUESSES_LEFT`, `INVALID_PAYLOAD`, `INVALID_SETTINGS`, `MAX_BELOW_CURRENT`, `RATE_LIMITED`, `INTERNAL`, and for impostor mode `NOT_PARTICIPANT`, `CANNOT_VOTE_SELF`, `INVALID_VOTE_TARGET`, `ANSWER_TOO_CLOSE`, `NOT_ALIVE`.

## Special cases

| Situation | Behaviour |
|---|---|
| Nobody guesses correctly | Round ends on the timer. Answer revealed. Setter still gets +3. |
| Setter disconnects | 30 s grace period. If they're not back, the round ends (`setter_timeout` / `setter_left`) with no setter points. |
| Setter leaves | Round ends immediately. Their future turns are removed. |
| Host leaves / offline > 20 s | Host passes to the longest-present online player. |
| Player joins after start | Joins as a guesser, gets one setter turn appended to the rotation. |
| Player offline in lobby / finished room | Removed after 2 minutes. |
| Fewer than 2 players remain mid-game | Game ends and shows the final leaderboard. |
| All players disconnect | Room kept for 10 minutes for reconnection, then deleted. |
| Everyone leaves | Room deleted immediately. |
| Guesser disconnects in an "all correct" round | Offline players aren't waited for. |
| Repeated guesses / duplicate submissions | Rejected without scoring (see guessing rules). |
