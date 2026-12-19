# Testing

| Layer | Command | What it covers |
|---|---|---|
| Unit + multiplayer integration | `npm test` | Game engine, text normalization, real Socket.IO server with many clients |
| Database | `TEST_DATABASE_URL=… npm test` | Migrations, persistence, RLS / access control |
| Browser end-to-end | `npm run test:e2e` | iPhone + iPad + desktop playing two impostor rounds through the real UI |
| Types | `npm run typecheck` | Server and client |

## 1. Server tests (`server/test/`)

```bash
npm test
```

- **`text.test.ts`**: answer normalization (Chinese and English, 臺/台 variants, full-width characters, punctuation, casing, spaces), input sanitization.
- **`room.test.ts`** (engine, fake timers): lobby rules, host-only actions, settings clamping, setter rotation (everyone sets exactly `roundsPerPlayer` times, same order each cycle), secret visibility, yes/no and open questions, question-mode enforcement, scoring (+10 / +5 / +3), duplicate and repeated guesses, max-guess limit, first-correct rule, timeouts, setter disconnect and grace period, setter leaving, host transfer, game ending with < 2 players, late joiners, offline guessers, empty and abandoned rooms, restart.
- **`content.test.ts`**: AI content validation (every rejection reason: leaks of the answer into the question or hint, Simplified Chinese, yes/no questions, lengths, unsafe terms, recent repeats, repetitive questions), every fallback entry passes validation, category planning, decks (AI batching per game, rejection of bad AI items, fallback on failure and on slow responses, circuit breaker, server-wide no-repeat memory), and the Claude request (mocked client: structured output, model, avoid list; refusal falls back).
- **`impostor.test.ts`** (engine, fake timers): preparing → answering → voting → last chance → reveal, the secret only in crew snapshots (an impostor's whole snapshot and all notifications are checked), impostor cap and fair rotation, hidden answers until voting, crew answers that leak the secret rejected (impostor answers not), scoring for caught / escaped / tie / correct last guess, vote validation, timeouts, a different secret every round, impostor leaving, fewer than 3 players, late joiners as spectators, no published roles.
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
  - impostor mode over sockets with a fake AI generator: one batch per game, the impostor's entire socket traffic is free of the secret until the reveal, voting, last chance, scoring; settings validation

## 2. Database test

Needs a **disposable** PostgreSQL database. The test drops and recreates the `public` schema.

```bash
# e.g. local Postgres
createdb guess_test
# optional: emulate Supabase's public API roles so the access-control checks run
psql -d guess_test -c "create role anon nologin; create role authenticated nologin;"
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/guess_test npm test
```

This checks that migrations apply and are idempotent, a full game is recorded, the secret answer is **absent from the DB mid-round** and present after reveal, scores and unique constraints work, and `anon` / `authenticated` get *permission denied* on tables even with Supabase-style default grants.

## 3. Browser end-to-end (`e2e/impostor.mjs`)

```bash
npm i -D playwright && npx playwright install chromium   # once
npm run build && npm start                               # terminal 1
npm run test:e2e                                         # terminal 2 (E2E_URL defaults to http://localhost:3001)
```

Three browser contexts play together: **iPhone 13** (390×844, touch), **iPad Pro 11 landscape** (1194×834), and **desktop** (1440×900).
- iPhone creates a room; iPad joins by typing the code (lower-case, to test normalization); desktop joins through the invite link
- ready-up, host opens Game Settings and goes back, starts the game
- 3 rounds: each player is setter once; secret entry with an alternative answer; the secret is absent from guessers' page HTML; yes/no and open questions answered by the setter; wrong guess, correct guess via an alternative or normalized text; repeated wrong guess rejected; answer revealed identically on all devices
- desktop page **reloaded mid-round** and returns to the game automatically
- iPad rotated to portrait, layout checked
- final leaderboard sorted and totals correct (54 points over 3 rounds)
- game shows up in Profile → history
- a second room fills to **8 players through the UI**; the 9th is told the room is full
- every screen is checked for **horizontal overflow**, and any console or page error fails the run

Screenshots of every screen are saved to `e2e/screenshots/`.

## Latest results (this build)

```
server:  105 passed (unit + engine 85, multiplayer 18, database 2)
e2e:     39/39 checks passed, 0 browser errors
e2e impostor mode: 21/21 checks passed, 0 browser errors
```

## Not covered by automation

- **Real Safari / WebKit.** The e2e run uses Chromium with iPhone and iPad device emulation (viewport, touch, mobile mode). It can't reproduce real iOS Safari behaviour such as the on-screen keyboard. The app handles the keyboard with `visualViewport` resizing, 16 px inputs (no auto-zoom) and safe-area insets, but please run the manual checklist below on real devices.
- Manual checklist on real devices:
  - [ ] iPhone Safari: tap the question input. The input and tab bar stay visible above the keyboard, and the page doesn't zoom.
  - [ ] iPhone with a notch / Dynamic Island: header and tab bar clear the safe areas.
  - [ ] iPad Safari: rotate during a round; the layout switches between 2 and 3 columns.
  - [ ] Lock the phone for 30 s mid-round, unlock: it reconnects to the same game.
  - [ ] "Add to Home Screen" on iOS: launches full-screen with the app icon.
