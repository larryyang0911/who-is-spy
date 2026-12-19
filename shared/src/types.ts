// Shared types between client and server.
// The server is authoritative: clients only ever receive a per-player RoomView.

export type QuestionMode = 'yesno' | 'open' | 'both';
/** classic: players take turns setting a secret answer.
 *  impostor (誰是臥底): civilians get one word, hidden spies a very similar word; players describe
 *  their word each turn and vote someone out until one side wins. */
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
  impostorCount: number; // spies per game, 1–2 (capped so spies are always a minority)
  impostorRounds: number; // number of games (局), each with a new word pair
  answerSeconds: number; // time to describe your word, per turn
  voteSeconds: number; // time to vote, per turn
  categories: ContentCategory[]; // empty = all categories
}

export type RoomStatus = 'lobby' | 'playing' | 'finished';
/** classic: setting → asking → reveal.
 *  impostor: preparing → (answering → voting → eliminated)×turns → reveal. One round = one game (局). */
export type RoundPhase = 'setting' | 'asking' | 'preparing' | 'answering' | 'voting' | 'eliminated' | 'reveal';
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
  | 'civilians_win' // 誰是臥底: every spy is out
  | 'spies_win'; // 誰是臥底: spies are no longer outnumbered (or the turn limit was reached)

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

export interface ImpostorTurnRecord {
  turn: number; // 1-based
  descriptions: { playerId: string; text: string | null }[];
  votes: { voterId: string; targetId: string }[];
  /** Voted out this turn (null on a tie or no votes). Their role is not revealed until the game ends. */
  eliminatedId: string | null;
}

export interface ImpostorSummary {
  category: ContentCategory;
  categoryLabel: string;
  civilianWord: string;
  spyWord: string;
  source: ContentSource;
  winner: 'civilians' | 'spies' | null; // null when the game was cut short
  impostors: { playerId: string; name: string }[];
  players: { playerId: string; name: string; word: string; spy: boolean; eliminatedTurn: number | null }[];
  turns: ImpostorTurnRecord[];
  points: { playerId: string; points: number; reason: ImpostorScoreReason }[];
}

export type ImpostorScoreReason = 'correct_vote' | 'civilian_out' | 'civilians_win' | 'spies_win';

/** player: holds a word this game. spectator: joined mid-game. Nobody is told whether they are a spy. */
export type ImpostorRole = 'player' | 'spectator';

/** Per-player view of a game of 誰是臥底. Secrets are filtered on the server. */
export interface ImpostorRoundView {
  myRole: ImpostorRole | null; // null while preparing
  /** Your own word (never anyone else's, never whether it is the spy word). */
  myWord: string | null;
  /** Still in the game (not voted out). */
  alive: boolean;
  categoryLabel: string | null;
  source: ContentSource | null;
  impostorCount: number;
  turn: number; // 1-based
  maxTurns: number;
  participants: string[];
  aliveIds: string[];
  eliminated: { playerId: string; turn: number }[];
  /** Finished turns of this game. */
  pastTurns: ImpostorTurnRecord[];
  /** This turn's descriptions: text is null until voting starts (except your own). */
  descriptions: { playerId: string; submitted: boolean; text: string | null }[];
  /** Who has voted (not for whom) until the turn ends. */
  voted: string[];
  myVote: string | null;
  /** During 'eliminated': who was just voted out (null on a tie). */
  lastEliminatedId: string | null;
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
