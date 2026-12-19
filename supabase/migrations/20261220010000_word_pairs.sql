-- 誰是臥底: traditional rules with word pairs and multi-turn elimination.
--   * One round row = one game (局). secret_answer holds the civilian word and
--     accepted_alternatives holds the spy word; public_question / impostor_hint are no longer used.
--   * New end reasons and score reasons for the elimination rules.

alter table public.rounds drop constraint if exists rounds_end_reason_check;
alter table public.rounds add constraint rounds_end_reason_check check (end_reason in
  ('all_correct', 'first_correct', 'timeout', 'setter_left', 'setter_timeout', 'not_enough_players',
   'voted', 'impostor_left', 'civilians_win', 'spies_win'));

alter table public.scores drop constraint if exists scores_reason_check;
alter table public.scores add constraint scores_reason_check check (reason in
  ('first_correct', 'correct', 'setter_complete', 'correct_vote', 'impostor_escape', 'impostor_steal',
   'civilian_out', 'civilians_win', 'spies_win'));
