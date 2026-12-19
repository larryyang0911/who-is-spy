-- GUESS TOGETHER: impostor mode with AI-generated round content.
--   * Impostor rounds have no Question Setter, so setter_player_id becomes optional.
--   * The generated content (category, public question, impostor hint, source) and the impostors
--     are stored when the round is revealed, like the secret answer.
--   * Recently revealed answers are read back on server start to avoid repeating content.

alter table public.rounds alter column setter_player_id drop not null;

alter table public.rounds
  add column if not exists game_mode           text not null default 'classic' check (game_mode in ('classic', 'impostor')),
  add column if not exists category            text,
  add column if not exists public_question     text,
  add column if not exists impostor_hint       text,
  add column if not exists content_source      text check (content_source in ('ai', 'fallback')),
  add column if not exists impostor_player_ids uuid[] not null default '{}';

alter table public.rounds drop constraint if exists rounds_end_reason_check;
alter table public.rounds add constraint rounds_end_reason_check check (end_reason in
  ('all_correct', 'first_correct', 'timeout', 'setter_left', 'setter_timeout', 'not_enough_players',
   'voted', 'impostor_left'));

alter table public.scores drop constraint if exists scores_reason_check;
alter table public.scores add constraint scores_reason_check check (reason in
  ('first_correct', 'correct', 'setter_complete', 'correct_vote', 'impostor_escape', 'impostor_steal'));

create index if not exists rounds_recent_impostor_idx on public.rounds (ended_at desc) where game_mode = 'impostor';
