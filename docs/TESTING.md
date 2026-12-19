# Testing

| Layer | Command | What it covers |
|---|---|---|
| Unit + multiplayer integration | `npm test` | Game engine, text normalization, real Socket.IO server with many clients |
| Database | `TEST_DATABASE_URL=… npm test` | Migrations, persistence, RLS / access control |
| Browser end-to-end | `npm run test:e2e` | iPhone + iPad + Android + desktop playing two full games of 誰是臥底 through the real UI |
| Types | `npm run typecheck` | Server and client |

## 1. Server tests (`server/test/`)

```bash
npm test
```

- **`text.test.ts`**: answer normalization (Chinese and English, 臺/台 variants, full-width characters, punctuation, casing, spaces), input sanitization.
- **`room.test.ts`** (engine, fake timers): lobby rules, host-only actions, settings clamping, setter rotation (everyone sets exactly `roundsPerPlayer` times, same order each cycle), secret visibility, yes/no and open questions, question-mode enforcement, scoring (+10 / +5 / +3), duplicate and repeated guesses, max-guess limit, first-correct rule, timeouts, setter disconnect and grace period, setter leaving, host transfer, game ending with < 2 players, late joiners, offline guessers, empty and abandoned rooms, restart.
- **`content.test.ts`**: word-pair validation (every rejection reason: same word, one word containing the other, non-Chinese text, Simplified Chinese, lengths, unsafe terms, recent repeats), `leaksWord` for descriptions, every fallback pair passes validation and no word appears twice in the bank, category planning, decks (AI batching per room, rejection of bad AI pairs, fallback on failure and on slow responses, circuit breaker, server-wide no-repeat memory passed to the AI as an avoid list), and the Claude request (mocked client: structured output, model, server-side fallback, avoid list; refusal falls back).
- **`impostor.test.ts`** (engine, fake timers): dealing (civilians share one word, the spy holds the other, either word can be the spy word), **secrecy** (nobody's snapshot or any notification contains the other word or a role), spy cap and fair rotation, descriptions containing your own word rejected with the same message for everyone, descriptions hidden until voting, **elimination over several turns** (the voted-out player can't describe or vote, their role stays hidden, scores stay 0 mid-game), ties, civilians win / spies win / turn limit, end-of-game scoring (+2 per civilian out, +5 / +3 for the winners, +1 per correct vote), vote validation, a new pair every game, players leaving (civilian, spy, below 3 players), late joiners as spectators.
- **`multiplayer.test.ts`** (real server, real `socket.io-client` connections):
  - two players play a complete game (questions, replies, guesses, rotation, final leaderboard, every event type emitted)
  - eight players join; a ninth gets `ROOM_FULL`
  - **secret protection**: in an 8-player game, every byte received by non-setters is checked to contain neither the answer nor its alternatives, even after other players guessed correctly
  - **simultaneous guesses**: 7 players guess correctly at the same moment, and exactly one gets +10
  - **duplicate submissions**: 5 identical correct guesses in a burst give one score
  - role and permission enforcement
  - reconnect with session token (score and correct state kept); a wrong token is rejected
  - setter disconnect, host leave, late join, second tab replaces the first, empty room deletion
  - rate limiting
  - 誰是臥底 over sockets with a fake AI generator: one batch per room, a full game over two turns (a civilian out, then the spy), no player's socket traffic contains the other word before the reveal, `ANSWER_TOO_CLOSE` / `CANNOT_VOTE_SELF` / `NOT_ALIVE`, scores credited only at the end; settings validation

## 2. Database test

Needs a **disposable** PostgreSQL database. The test drops and recreates the `public` schema.

```bash
# e.g. local Postgres
createdb guess_test
# optional: emulate Supabase's public API roles so the access-control checks run
psql -d guess_test -c "create role anon nologin; create role authenticated nologin;"
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/guess_test npm test
```

This checks that migrations apply and are idempotent, a full game is recorded, the word pair is **absent from the DB mid-game** and present after reveal (civilian word in `secret_answer`, spy word in `accepted_alternatives`), scores and unique constraints work, and `anon` / `authenticated` get *permission denied* on tables even with Supabase-style default grants.

## 3. Browser end-to-end (`e2e/impostor.mjs`)

```bash
npm i -D playwright && npx playwright install chromium   # once
npm run build && npm start                               # terminal 1
npm run test:e2e                                         # terminal 2 (E2E_URL defaults to http://localhost:3001)
```

Four browser contexts play together: **iPhone 14**, **iPad (gen 7)**, **Pixel 7** and **desktop** (1366×860).
- the home page is the 誰是臥底 game, with no game-mode switch
- iPhone creates a room; the others join through the invite link and get ready
- each game: exactly 3 + 1 words dealt; the spy's screen never shows the civilian word or says they are the spy
- a description containing your own word is refused
- turn 1: all four descriptions listed, a civilian is voted out, the elimination card shows no role, words stay secret
- turn 2: the eliminated player has no description box, can't vote, and only the 3 living players are listed
- game 1: civilians vote the spy out (civilians win); game 2: a second civilian goes out (spy wins)
- both words and every role revealed on all devices; final leaderboard shown to everyone
- screens checked for **horizontal overflow**; any console or page error fails the run

Screenshots of every screen are saved to `e2e/screenshots/`.

## Latest results (this build)

```
server:  101 passed (unit + engine 81, multiplayer 18, database 2 against local PostgreSQL 16)
e2e:     40/40 checks passed, 0 browser errors
```

## Not covered by automation

- **Real Safari / WebKit.** The e2e run uses Chromium with iPhone and iPad device emulation (viewport, touch, mobile mode). It can't reproduce real iOS Safari behaviour such as the on-screen keyboard. The app handles the keyboard with `visualViewport` resizing, 16 px inputs (no auto-zoom) and safe-area insets, but please run the manual checklist below on real devices.
- Manual checklist on real devices:
  - [ ] iPhone Safari: tap the description input. The input stays visible above the keyboard, and the page doesn't zoom.
  - [ ] iPhone with a notch / Dynamic Island: header and tab bar clear the safe areas.
  - [ ] iPad Safari: rotate during a game; the layout adapts.
  - [ ] Lock the phone for 30 s mid-game, unlock: it reconnects to the same game with the same word.
  - [ ] "Add to Home Screen" on iOS: launches full-screen with the app icon.
