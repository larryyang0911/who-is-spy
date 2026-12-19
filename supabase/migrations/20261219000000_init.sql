-- GUESS TOGETHER — initial schema
-- Works on Supabase PostgreSQL and on any PostgreSQL 14+.
--
-- Access model:
--   * The game server connects with the database connection string (server-side secret only)
--     and is the ONLY writer/reader.
--   * Row Level Security is enabled on every table with NO policies for the public
--     `anon` / `authenticated` roles, so nothing is readable or writable through the
--     Supabase public API (PostgREST) with the anon key.
--   * Secret answers are written to `rounds.secret_answer` only when the round is revealed.

create table if not exists public.users (
  id            uuid primary key,
  display_name  text not null check (char_length(display_name) between 1 and 32),
  avatar        text not null,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

create table if not exists public.rooms (
  id          uuid primary key,
  code        text not null check (code ~ '^[A-Z0-9]{4,8}$'),
  status      text not null default 'lobby' check (status in ('lobby', 'playing', 'finished', 'closed')),
  settings    jsonb not null,
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
-- A code may be reused over time, but only one open room may hold it.
create unique index if not exists rooms_code_open_uidx on public.rooms (code) where status <> 'closed';
create index if not exists rooms_created_at_idx on public.rooms (created_at desc);

create table if not exists public.room_players (
  id            uuid primary key,
  room_id       uuid not null references public.rooms (id) on delete cascade,
  user_id       uuid references public.users (id) on delete set null,
  display_name  text not null check (char_length(display_name) between 1 and 32),
  avatar        text not null,
  is_host       boolean not null default false,
  joined_at     timestamptz not null default now(),
  left_at       timestamptz
);
create index if not exists room_players_room_idx on public.room_players (room_id);
create index if not exists room_players_user_idx on public.room_players (user_id);

create table if not exists public.games (
  id               uuid primary key,
  room_id          uuid not null references public.rooms (id) on delete cascade,
  settings         jsonb not null,
  total_rounds     integer not null check (total_rounds > 0),
  status           text not null default 'playing' check (status in ('playing', 'finished')),
  final_standings  jsonb,
  started_at       timestamptz not null default now(),
  ended_at         timestamptz
);
create index if not exists games_room_idx on public.games (room_id);

create table if not exists public.rounds (
  id                      uuid primary key,
  game_id                 uuid not null references public.games (id) on delete cascade,
  round_index             integer not null check (round_index >= 0),
  setter_player_id        uuid not null references public.room_players (id) on delete cascade,
  secret_answer           text,          -- written only at reveal time
  accepted_alternatives   text[] not null default '{}',
  end_reason              text check (end_reason in
                            ('all_correct', 'first_correct', 'timeout', 'setter_left', 'setter_timeout', 'not_enough_players')),
  started_at              timestamptz not null default now(),
  ended_at                timestamptz,
  unique (game_id, round_index)
);
create index if not exists rounds_setter_idx on public.rounds (setter_player_id);

create table if not exists public.questions (
  id               uuid primary key,
  round_id         uuid not null references public.rounds (id) on delete cascade,
  asker_player_id  uuid not null references public.room_players (id) on delete cascade,
  kind             text not null check (kind in ('yesno', 'open')),
  question_text    text not null check (char_length(question_text) between 1 and 200),
  reply_yesno      text check (reply_yesno in ('yes', 'no', 'unsure')),
  reply_text       text check (reply_text is null or char_length(reply_text) <= 200),
  asked_at         timestamptz not null default now(),
  replied_at       timestamptz
);
create index if not exists questions_round_idx on public.questions (round_id, asked_at);

create table if not exists public.guesses (
  id          uuid primary key,
  round_id    uuid not null references public.rounds (id) on delete cascade,
  player_id   uuid not null references public.room_players (id) on delete cascade,
  guess_text  text not null check (char_length(guess_text) between 1 and 100),
  is_correct  boolean not null,
  points      integer not null default 0 check (points >= 0),
  created_at  timestamptz not null default now()
);
create index if not exists guesses_round_idx on public.guesses (round_id, created_at);
-- Defence in depth: a player can be correct at most once per round.
create unique index if not exists guesses_one_correct_uidx on public.guesses (round_id, player_id) where is_correct;

create table if not exists public.scores (
  id          bigint generated always as identity primary key,
  game_id     uuid not null references public.games (id) on delete cascade,
  round_id    uuid not null references public.rounds (id) on delete cascade,
  player_id   uuid not null references public.room_players (id) on delete cascade,
  points      integer not null check (points > 0),
  reason      text not null check (reason in ('first_correct', 'correct', 'setter_complete')),
  created_at  timestamptz not null default now(),
  -- prevents repeated scoring for the same reason in the same round
  unique (round_id, player_id, reason)
);
create index if not exists scores_game_player_idx on public.scores (game_id, player_id);

-- Leaderboard helper (server-side use only; inherits table RLS).
create or replace view public.game_player_totals as
  select s.game_id, s.player_id, rp.display_name, sum(s.points)::int as total_points
  from public.scores s
  join public.room_players rp on rp.id = s.player_id
  group by s.game_id, s.player_id, rp.display_name;

-- ---------------------------------------------------------------- access control
alter table public.users        enable row level security;
alter table public.rooms        enable row level security;
alter table public.room_players enable row level security;
alter table public.games        enable row level security;
alter table public.rounds       enable row level security;
alter table public.questions    enable row level security;
alter table public.guesses      enable row level security;
alter table public.scores       enable row level security;

-- On Supabase, remove the default grants for the public API roles entirely.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
    execute 'revoke all on public.game_player_totals from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
    execute 'revoke all on public.game_player_totals from authenticated';
  end if;
end
$$;

-- Views run with the privileges of the querying role so RLS applies (PostgreSQL 15+).
do $$
begin
  if current_setting('server_version_num')::int >= 150000 then
    execute 'alter view public.game_player_totals set (security_invoker = true)';
  end if;
end
$$;
