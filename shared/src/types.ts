// Shared types between client and server.
// The server is authoritative: clients only ever receive a per-player RoomView.

export type QuestionMode = 'yesno' | 'open' | 'both';
/** classic: players take turns setting a secret answer.
 *  impostor: the server (AI) generates a secret answer each round; hidden impostors only get a category hint. */
export type GameMode = 'classic' | 'impostor';
export type ContentCategory =
  | 'everyday'
  | 'food'
  | 'animals'
  | 'geography'
  | 'transport'
  | 'aviation'
  | 'technology'
  | 'entertainment'
  | 'school'
  | 'places'
  | 'occupations'
  | 'nature'
  | 'abstract'
  | 'unusual';
/** all_correct: round ends when every guesser is correct (or time runs out).
 *  first_correct: round ends at the first correct guess (or time runs out). */
export type EndRule = 'all_correct' | 'first_correct';

export interface RoomSettings {
  maxPlayers: number; // 2–8
  roundsPerPlayer: number; // number of times each player becomes Question Setter
  roundSeconds: number; // asking/guessing phase length
  setterSeconds: number; // time the setter has to enter a secret answer
  questionMode: QuestionMode;
  endRule: EndRule;
  maxGuesses: number; // per player per round, 0 = unlimited
  gameMode: GameMode;
  // ---- impostor mode ----
  impostorCount: number; // 1–2 (capped so impostors are always a minority)
  impostorRounds: number; // total rounds in impostor mode
  answerSeconds: number; // time to answer the public question
  voteSeconds: number; // time to vote for the impostor
  categories: ContentCategory[]; // empty = all categories
}

export type RoomStatus = 'lobby' | 'playing' | 'finished';
/** classic: setting → asking → reveal. impostor: preparing → answering → voting → (last_chance) → reveal. */
export type RoundPhase = 'setting' | 'asking' | 'preparing' | 'answering' | 'voting' | 'last_chance' | 'reveal';
export type PlayerRole = 'setter' | 'guesser' | null;
export type YesNo = 'yes' | 'no' | 'unsure';
export type QuestionKind = 'yesno' | 'open';

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: string;
  online: boolean;
  ready: boolean;
  isHost: boolean;
  role: PlayerRole;
  score: number;
  correctGuesses: number;
  setterRounds: number;
  joinedMidGame: boolean;
}

export interface QuestionItem {
  id: string;
  askerId: string;
  kind: QuestionKind;
  text: string;
  reply: { yesno?: YesNo; text?: string } | null;
  askedAt: number;
  repliedAt: number | null;
}

export interface GuessFeedItem {
  id: string;
  playerId: string;
  /** Wrong guesses are shown to everyone; correct guess text is hidden (null) until reveal. */
  text: string | null;
  correct: boolean;
  points: number;
  at: number;
}

export type RoundEndReason =
  | 'all_correct'
  | 'first_correct'
  | 'timeout'
  | 'setter_left'
  | 'setter_timeout'
  | 'not_enough_players'
  | 'voted' // impostor mode: votes resolved
  | 'impostor_left'; // impostor mode: an impostor left mid-round

export interface RoundSummary {
  index: number;
  setterId: string;
  setterName: string;
  answer: string | null; // null when the setter never submitted
  alternatives: string[];
  endReason: RoundEndReason;
  correct: { playerId: string; name: string; points: number; at: number }[];
  setterPoints: number;
  questionCount: number;
  guessCount: number;
  /** Impostor mode only. */
  impostor?: ImpostorSummary;
}

export type ContentSource = 'ai' | 'fallback';

export interface ImpostorSummary {
  question: string;
  category: ContentCategory;
  categoryLabel: string;
  hint: string;
  source: ContentSource;
  impostors: { playerId: string; name: string }[];
  answers: { playerId: string; name: string; text: string | null }[];
  votes: { voterId: string; targetId: string }[];
  accusedId: string | null; // most-voted player (null on a tie / no votes)
  caught: boolean; // accused player was an impostor
  lastChance: { playerId: string; guess: string | null; correct: boolean } | null;
  points: { playerId: string; points: number; reason: ImpostorScoreReason }[];
}

export type ImpostorScoreReason = 'correct_vote' | 'impostor_escape' | 'impostor_steal';

export type ImpostorRole = 'crew' | 'impostor' | 'spectator';

/** Per-player view of an impostor-mode round. Secrets are filtered on the server. */
export interface ImpostorRoundView {
  myRole: ImpostorRole | null; // null while preparing
  question: string | null; // public question, everyone (null while preparing)
  categoryLabel: string | null;
  /** Category hint: shown to impostors (and to crew, so they know what impostors know). */
  hint: string | null;
  /** Secret answer: crew only, never impostors or spectators. */
  secret: string | null;
  source: ContentSource | null;
  impostorCount: number;
  participants: string[]; // player ids taking part in this round
  /** Answers: text is null until voting starts (except your own). */
  answers: { playerId: string; submitted: boolean; text: string | null }[];
  /** Who has voted (not for whom) until reveal. */
  voted: string[];
  myVote: string | null;
  /** During last_chance: the caught impostor who may guess the secret. */
  lastChancePlayerId: string | null;
}

export interface RoundView {
  index: number; // 0-based
  total: number;
  setterId: string;
  phase: RoundPhase;
  phaseEndsAt: number; // epoch ms (server clock)
  questions: QuestionItem[];
  guesses: GuessFeedItem[];
  /** Only present for the Question Setter while the round is unrevealed. */
  mySecret?: { answer: string; alternatives: string[] };
  myGuessCount: number;
  iAmCorrect: boolean;
  summary?: RoundSummary; // present during reveal
  /** Impostor mode only. */
  impostor?: ImpostorRoundView;
}

export interface Standing {
  playerId: string;
  name: string;
  avatar: string;
  score: number;
  correctGuesses: number;
  setterRounds: number;
  rank: number;
}

export interface RoomView {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: RoomSettings;
  players: PublicPlayer[];
  meId: string;
  round: RoundView | null;
  history: RoundSummary[];
  standings: Standing[] | null; // present when finished
  serverNow: number;
}

export interface Session {
  playerId: string;
  token: string;
  code: string;
}

export interface ErrorPayload {
  code: string;
  message: string;
}

export type Ack<T> = { ok: true; data: T } | { ok: false; error: ErrorPayload };

export interface JoinResult {
  room: RoomView;
  session: Session;
}

export interface GuessResult {
  correct: boolean;
  points: number;
}

// ---------- client -> server payloads ----------
export interface CreateRoomPayload {
  name: string;
  avatar: string;
  profileId?: string;
  settings?: Partial<RoomSettings>;
}
export interface JoinRoomPayload {
  code: string;
  name: string;
  avatar: string;
  profileId?: string;
}
export interface ReconnectPayload {
  code: string;
  playerId: string;
  token: string;
}
export interface ProfilePayload {
  name?: string;
  avatar?: string;
}
export interface ReadyPayload {
  ready: boolean;
}
export interface AnswerSubmitPayload {
  answer: string;
  alternatives?: string[];
}
export interface QuestionSubmitPayload {
  kind: QuestionKind;
  text: string;
}
export interface QuestionReplyPayload {
  questionId: string;
  yesno?: YesNo;
  text?: string;
}
export interface GuessSubmitPayload {
  text: string;
}
export interface ImpostorAnswerPayload {
  text: string;
}
export interface ImpostorVotePayload {
  targetId: string;
}
export interface ImpostorLastChancePayload {
  text: string;
}

// ---------- server -> client notification payloads ----------
export interface NotifyPlayer {
  playerId: string;
  name: string;
}
export interface NotifyRoundStart {
  index: number;
  total: number;
  setterId: string;
  setterName: string;
  phaseEndsAt: number;
}
export interface NotifyGameUpdate {
  phase: RoundPhase | null;
  roundIndex: number | null;
  phaseEndsAt: number | null;
}
export interface NotifyGuessResult {
  playerId: string;
  name: string;
  correct: boolean;
  points: number;
  first: boolean;
}
export interface NotifyScoreUpdate {
  scores: { playerId: string; score: number }[];
}
export interface NotifyQuestion {
  question: QuestionItem;
}
