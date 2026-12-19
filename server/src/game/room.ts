import { randomBytes, randomUUID } from 'node:crypto';
import {
  DEFAULT_SETTINGS,
  IMPOSTOR_MIN_PLAYERS,
  IMPOSTOR_SCORING,
  ELIMINATED_SECONDS,
  LIMITS,
  MIN_PLAYERS,
  REVEAL_SECONDS,
  SCORING,
  SETTING_BOUNDS,
  categoryLabel,
  isAvatar,
  isCategory,
} from '@shared/constants';
import { normalizeAnswer, sanitizeText } from '@shared/text';
import type {
  GameMode,
  ContentCategory,
  GuessFeedItem,
  ImpostorRoundView,
  ImpostorScoreReason,
  ImpostorSummary,
  ImpostorTurnRecord,
  GuessResult,
  PublicPlayer,
  QuestionItem,
  QuestionKind,
  RoomSettings,
  RoomStatus,
  RoomView,
  RoundEndReason,
  RoundPhase,
  RoundSummary,
  RoundView,
  Standing,
  YesNo,
} from '@shared/types';
import type { Persistence } from '../db/persistence';
import { ContentService, type ContentDeck, type RoundContent } from '../content';
import { leaksWord } from '../content/validate';
import { log } from '../log';
import { E } from './errors';

export interface RoomTiming {
  /** How long an offline player stays in a lobby / finished room before being removed. */
  lobbyGraceMs: number;
  /** How long the Question Setter may be offline before their round is ended. */
  setterGraceMs: number;
  /** How long the host may be offline before host is handed to someone else. */
  hostGraceMs: number;
  /** How long a room with nobody online survives. */
  emptyRoomMs: number;
  revealMs: number;
}

export const DEFAULT_TIMING: RoomTiming = {
  lobbyGraceMs: 2 * 60_000,
  setterGraceMs: 30_000,
  hostGraceMs: 20_000,
  emptyRoomMs: 10 * 60_000,
  revealMs: REVEAL_SECONDS * 1000,
};

export interface RoomDeps {
  persistence: Persistence;
  /** A state change happened: send fresh per-player snapshots. */
  onChange: (room: Room) => void;
  /** A notification for everyone in the room (toasts, sounds, animations). */
  onNotify: (room: Room, event: string, payload: unknown) => void;
  /** Room has no players left (or was abandoned) and should be dropped. */
  onEmpty: (room: Room) => void;
  timing?: Partial<RoomTiming>;
  now?: () => number;
  /** Source of AI-generated rounds (impostor mode). Defaults to the fallback database only. */
  content?: ContentService;
  /** When set, every room is forced into this game mode (the standalone 誰是臥底 site uses 'impostor'). */
  lockedMode?: GameMode;
}

export interface PlayerState {
  id: string;
  token: string;
  profileId: string | null;
  name: string;
  avatar: string;
  online: boolean;
  ready: boolean;
  joinedAt: number;
  joinedMidGame: boolean;
  score: number;
  correctGuesses: number;
  setterRounds: number; // classic: completed setter turns; 誰是臥底: games played as a spy (counted at reveal)
  /** 誰是臥底: times picked as a spy this session (private; used for fair selection). */
  impostorPicks: number;
  timers: NodeJS.Timeout[];
}

interface ImpostorState {
  /** The pair for this game, already oriented (civilianWord goes to civilians). */
  content: RoundContent | null;
  participants: string[];
  impostors: Set<string>;
  words: Map<string, string>; // playerId -> the word they hold
  alive: Set<string>;
  eliminated: { playerId: string; turn: number }[];
  turn: number; // 1-based, 0 before the first turn
  maxTurns: number;
  turnAlive: string[]; // players alive when the current turn started
  descriptions: Map<string, string>;
  votes: Map<string, string>; // voter -> target
  turns: ImpostorTurnRecord[];
  lastEliminatedId: string | null;
  /** Credited only when the game ends, so scores never give roles away mid-game. */
  correctVotes: Map<string, number>; // civilian -> votes cast for a spy
  civiliansOut: number;
}

interface RoundState {
  id: string;
  index: number;
  setterId: string;
  phase: RoundPhase;
  phaseEndsAt: number;
  answer: string | null;
  alternatives: string[];
  accepted: Set<string>; // normalized accepted answers
  questions: QuestionItem[];
  guesses: GuessFeedItem[];
  guessCounts: Map<string, number>;
  tried: Map<string, Set<string>>; // playerId -> normalized wrong guesses
  correct: { playerId: string; points: number; at: number }[];
  summary: RoundSummary | null;
  /** Impostor mode only. */
  imp?: ImpostorState;
}

interface GameState {
  id: string;
  mode: 'classic' | 'impostor';
  rotation: string[]; // classic: setter player id per round
  total: number; // impostor: number of rounds
  roundIndex: number;
  round: RoundState | null;
  deck: ContentDeck | null;
}

export function clampSettings(base: RoomSettings, patch: Partial<RoomSettings>): RoomSettings {
  const next = { ...base };
  const num = (k: keyof typeof SETTING_BOUNDS) => {
    const v = patch[k];
    if (v === undefined) return;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw E.invalidSettings();
    const { min, max } = SETTING_BOUNDS[k];
    next[k] = Math.min(max, Math.max(min, Math.round(v)));
  };
  num('maxPlayers');
  num('roundsPerPlayer');
  num('roundSeconds');
  num('setterSeconds');
  num('maxGuesses');
  num('impostorCount');
  num('impostorRounds');
  num('answerSeconds');
  num('voteSeconds');
  if (patch.gameMode !== undefined) {
    if (!['classic', 'impostor'].includes(patch.gameMode)) throw E.invalidSettings();
    next.gameMode = patch.gameMode;
  }
  if (patch.categories !== undefined) {
    if (!Array.isArray(patch.categories)) throw E.invalidSettings();
    next.categories = [...new Set(patch.categories.filter(isCategory))] as ContentCategory[];
  }
  if (patch.questionMode !== undefined) {
    if (!['yesno', 'open', 'both'].includes(patch.questionMode)) throw E.invalidSettings();
    next.questionMode = patch.questionMode;
  }
  if (patch.endRule !== undefined) {
    if (!['all_correct', 'first_correct'].includes(patch.endRule)) throw E.invalidSettings();
    next.endRule = patch.endRule;
  }
  return next;
}

const COMPLETED_REASONS: RoundEndReason[] = ['all_correct', 'first_correct', 'timeout'];

export class Room {
  readonly id = randomUUID();
  readonly createdAt: number;
  hostId = '';
  status: RoomStatus = 'lobby';
  settings: RoomSettings;
  readonly players = new Map<string, PlayerState>();
  history: RoundSummary[] = [];
  standings: Standing[] | null = null;
  private game: GameState | null = null;
  private phaseTimer: NodeJS.Timeout | null = null;
  private emptyTimer: NodeJS.Timeout | null = null;
  private destroyed = false;
  private readonly timing: RoomTiming;
  private readonly now: () => number;
  private readonly content: ContentService;

  constructor(
    readonly code: string,
    private readonly deps: RoomDeps,
    settings?: Partial<RoomSettings>,
  ) {
    this.timing = { ...DEFAULT_TIMING, ...deps.timing };
    this.now = deps.now ?? Date.now;
    this.content = deps.content ?? new ContentService();
    this.createdAt = this.now();
    this.settings = this.lock(clampSettings(DEFAULT_SETTINGS, settings ?? {}));
    deps.persistence.roomCreated({ id: this.id, code, settings: this.settings, createdAt: this.createdAt });
  }

  private lock(s: RoomSettings): RoomSettings {
    const mode = this.deps.lockedMode;
    return mode && s.gameMode !== mode ? { ...s, gameMode: mode } : s;
  }

  // ------------------------------------------------------------------ players

  get isDestroyed() {
    return this.destroyed;
  }

  get onlineCount() {
    let n = 0;
    for (const p of this.players.values()) if (p.online) n++;
    return n;
  }

  get currentRound(): RoundState | null {
    return this.game?.round ?? null;
  }

  get totalRounds(): number {
    if (!this.game) return 0;
    return this.game.mode === 'impostor' ? this.game.total : this.game.rotation.length;
  }

  get isImpostorGame(): boolean {
    return this.game?.mode === 'impostor';
  }

  addPlayer(input: { name: string; avatar: string; profileId?: string | null }): PlayerState {
    if (this.destroyed) throw E.roomNotFound();
    if (this.players.size >= this.settings.maxPlayers) throw E.roomFull();
    const name = this.uniqueName(this.cleanName(input.name));
    const player: PlayerState = {
      id: randomUUID(),
      token: randomBytes(24).toString('base64url'),
      profileId: input.profileId ?? null,
      name,
      avatar: isAvatar(input.avatar) ? input.avatar : 'fox',
      online: true,
      ready: false,
      joinedAt: this.now(),
      joinedMidGame: this.status === 'playing',
      score: 0,
      correctGuesses: 0,
      setterRounds: 0,
      impostorPicks: 0,
      timers: [],
    };
    this.players.set(player.id, player);
    if (!this.hostId) this.hostId = player.id;
    if (this.status === 'playing' && this.game?.mode === 'classic') {
      // Late joiner: give them one Question Setter turn at the end of the rotation.
      this.game.rotation.push(player.id);
    }
    // Impostor mode: late joiners watch the current round and take part from the next one.
    this.cancelEmptyTimer();
    this.deps.persistence.playerJoined({
      id: player.id,
      roomId: this.id,
      profileId: player.profileId,
      name: player.name,
      avatar: player.avatar,
      isHost: this.hostId === player.id,
      joinedAt: player.joinedAt,
    });
    this.deps.onNotify(this, 'player:joined', { playerId: player.id, name: player.name });
    this.changed();
    return player;
  }

  authenticate(playerId: string, token: string): PlayerState {
    const p = this.players.get(playerId);
    if (!p || p.token.length !== token.length || p.token !== token) throw E.badSession();
    return p;
  }

  setOnline(playerId: string, online: boolean) {
    const p = this.players.get(playerId);
    if (!p || p.online === online) return;
    p.online = online;
    if (online) {
      this.clearPlayerTimers(p);
      this.cancelEmptyTimer();
      this.deps.onNotify(this, 'player:reconnect', { playerId: p.id, name: p.name });
    } else {
      this.deps.onNotify(this, 'player:disconnect', { playerId: p.id, name: p.name });
      this.scheduleOfflineHandling(p);
      // A guesser dropping can complete an "everyone guessed" round.
      this.checkAllCorrect();
      this.checkImpostorProgress();
      if (this.onlineCount === 0) this.startEmptyTimer();
    }
    this.changed();
  }

  /** Explicit leave (or removal after a long disconnect). */
  removePlayer(playerId: string) {
    const p = this.players.get(playerId);
    if (!p) return;
    this.clearPlayerTimers(p);
    this.players.delete(playerId);
    this.deps.persistence.playerUpdated({ id: p.id, leftAt: this.now() });
    this.deps.onNotify(this, 'player:left', { playerId: p.id, name: p.name });

    if (this.players.size === 0) {
      this.destroy();
      this.deps.onEmpty(this);
      return;
    }
    if (this.hostId === playerId) this.transferHost();

    if (this.status === 'playing' && this.game) {
      const g = this.game;
      // Drop the player's future turns.
      g.rotation = g.rotation.filter((id, i) => i <= g.roundIndex || id !== playerId);
      const r = g.round;
      const min = g.mode === 'impostor' ? IMPOSTOR_MIN_PLAYERS : MIN_PLAYERS;
      if (this.players.size < min) {
        if (r && r.phase !== 'reveal') this.endCurrentRound('not_enough_players', { advance: false });
        this.endGame();
        return;
      }
      if (r?.imp) {
        this.impostorPlayerLeft(r, r.imp, playerId);
      } else if (r && r.setterId === playerId && r.phase !== 'reveal') {
        this.endRound('setter_left');
      } else {
        this.checkAllCorrect();
      }
    }
    this.changed();
  }

  setProfile(playerId: string, patch: { name?: string; avatar?: string }) {
    const p = this.mustPlayer(playerId);
    if (patch.name !== undefined) {
      if (this.status === 'playing') throw E.notLobby();
      const name = this.cleanName(patch.name);
      if (name !== p.name) p.name = this.uniqueName(name, p.id);
    }
    if (patch.avatar !== undefined && isAvatar(patch.avatar)) p.avatar = patch.avatar;
    this.deps.persistence.playerUpdated({ id: p.id, name: p.name, avatar: p.avatar });
    this.changed();
  }

  setReady(playerId: string, ready: boolean) {
    const p = this.mustPlayer(playerId);
    if (this.status === 'playing') throw E.notLobby();
    p.ready = ready;
    this.changed();
  }

  updateSettings(playerId: string, patch: Partial<RoomSettings>) {
    this.mustHost(playerId);
    if (this.status === 'playing') throw E.notLobby();
    const next = this.lock(clampSettings(this.settings, patch));
    if (next.maxPlayers < this.players.size) throw E.tooFewForMax();
    this.settings = next;
    // Settings changed → everyone should re-confirm.
    for (const p of this.players.values()) if (p.id !== this.hostId) p.ready = false;
    this.deps.persistence.roomSettingsUpdated({ id: this.id, settings: next });
    this.deps.onNotify(this, 'room:settings', { settings: next });
    this.changed();
  }

  // ------------------------------------------------------------------ game flow

  startGame(playerId: string) {
    this.mustHost(playerId);
    if (this.status !== 'lobby') throw E.notLobby();
    if (this.players.size < MIN_PLAYERS) throw E.notEnoughPlayers();
    const impostorMode = this.settings.gameMode === 'impostor';
    if (impostorMode && this.players.size < IMPOSTOR_MIN_PLAYERS) throw E.notEnoughPlayersImpostor();
    for (const p of this.players.values()) {
      if (p.id !== this.hostId && !p.ready) throw E.notAllReady();
    }
    if (impostorMode) {
      this.startImpostorGame();
      return;
    }
    const order = shuffle([...this.players.keys()]);
    const rotation: string[] = [];
    for (let i = 0; i < this.settings.roundsPerPlayer; i++) rotation.push(...order);
    for (const p of this.players.values()) {
      p.score = 0;
      p.correctGuesses = 0;
      p.setterRounds = 0;
      p.joinedMidGame = false;
    }
    this.history = [];
    this.standings = null;
    this.status = 'playing';
    this.game = { id: randomUUID(), mode: 'classic', rotation, total: rotation.length, roundIndex: -1, round: null, deck: null };
    this.deps.persistence.roomStatus({ id: this.id, status: 'playing' });
    this.deps.persistence.gameStarted({
      id: this.game.id,
      roomId: this.id,
      settings: this.settings,
      totalRounds: rotation.length,
      startedAt: this.now(),
    });
    this.deps.onNotify(this, 'game:start', { totalRounds: rotation.length, order });
    this.beginRound(0);
  }

  submitAnswer(playerId: string, rawAnswer: string, rawAlternatives: string[] = []) {
    const r = this.mustRound();
    if (r.setterId !== playerId) throw E.notSetter();
    if (r.phase !== 'setting') throw E.wrongPhase();
    const answer = sanitizeText(rawAnswer, LIMITS.answerMax);
    if (!normalizeAnswer(answer)) throw E.invalidAnswer();
    const alternatives: string[] = [];
    const accepted = new Set([normalizeAnswer(answer)]);
    for (const raw of rawAlternatives.slice(0, LIMITS.alternativesMax)) {
      const alt = sanitizeText(raw, LIMITS.answerMax);
      const n = normalizeAnswer(alt);
      if (!n || accepted.has(n)) continue;
      accepted.add(n);
      alternatives.push(alt);
    }
    r.answer = answer;
    r.alternatives = alternatives;
    r.accepted = accepted;
    this.setPhase(r, 'asking', this.settings.roundSeconds * 1000);
    const setter = this.players.get(r.setterId);
    this.deps.onNotify(this, 'round:start', {
      index: r.index,
      total: this.totalRounds,
      setterId: r.setterId,
      setterName: setter?.name ?? '',
      phaseEndsAt: r.phaseEndsAt,
    });
    this.changed();
  }

  submitQuestion(playerId: string, kind: QuestionKind, rawText: string): QuestionItem {
    const r = this.mustRound();
    this.mustPlayer(playerId);
    if (r.phase !== 'asking') throw E.wrongPhase();
    if (r.setterId === playerId) throw E.setterCannot();
    const mode = this.settings.questionMode;
    if (mode !== 'both' && mode !== kind) throw E.modeNotAllowed();
    const text = sanitizeText(rawText, LIMITS.questionMax);
    if (!text) throw E.emptyText();
    if (r.questions.length >= LIMITS.questionsPerRound) throw E.roundLimit();
    const pending = r.questions.filter((q) => q.askerId === playerId && !q.reply).length;
    if (pending >= 3) throw E.tooManyPending();
    const q: QuestionItem = {
      id: randomUUID(),
      askerId: playerId,
      kind,
      text,
      reply: null,
      askedAt: this.now(),
      repliedAt: null,
    };
    r.questions.push(q);
    this.deps.persistence.questionAsked({ roundId: r.id, question: q });
    this.deps.onNotify(this, 'question:submit', { question: q });
    this.changed();
    return q;
  }

  replyQuestion(playerId: string, questionId: string, yesno?: YesNo, rawText?: string): QuestionItem {
    const r = this.mustRound();
    if (r.setterId !== playerId) throw E.notSetter();
    if (r.phase !== 'asking') throw E.wrongPhase();
    const q = r.questions.find((x) => x.id === questionId);
    if (!q) throw E.questionNotFound();
    if (q.reply) throw E.alreadyReplied();
    const text = rawText !== undefined ? sanitizeText(rawText, LIMITS.replyMax) : '';
    if (q.kind === 'yesno') {
      if (!yesno || !['yes', 'no', 'unsure'].includes(yesno)) throw E.invalidPayload('請選擇 是／否／不確定');
      q.reply = text ? { yesno, text } : { yesno };
    } else {
      if (!text && !yesno) throw E.emptyText();
      q.reply = {};
      if (text) q.reply.text = text;
      if (yesno) q.reply.yesno = yesno;
    }
    q.repliedAt = this.now();
    this.deps.persistence.questionReplied({ id: q.id, ...q.reply, repliedAt: q.repliedAt });
    this.deps.onNotify(this, 'question:reply', { question: q });
    this.changed();
    return q;
  }

  submitGuess(playerId: string, rawText: string): GuessResult {
    const r = this.mustRound();
    const p = this.mustPlayer(playerId);
    if (r.phase !== 'asking') throw E.wrongPhase();
    if (r.setterId === playerId) throw E.setterCannot();
    if (r.correct.some((c) => c.playerId === playerId)) throw E.alreadyCorrect();
    const text = sanitizeText(rawText, LIMITS.guessMax);
    const norm = normalizeAnswer(text);
    if (!norm) throw E.emptyText();
    const tried = r.tried.get(playerId) ?? new Set<string>();
    if (tried.has(norm)) throw E.duplicateGuess();
    const used = r.guessCounts.get(playerId) ?? 0;
    if (this.settings.maxGuesses > 0 && used >= this.settings.maxGuesses) throw E.noGuessesLeft();
    if (r.guesses.length >= LIMITS.guessesPerRound) throw E.roundLimit();

    r.guessCounts.set(playerId, used + 1);
    const correct = r.accepted.has(norm);
    const first = correct && r.correct.length === 0;
    const points = correct ? (first ? SCORING.firstCorrect : SCORING.laterCorrect) : 0;
    const at = this.now();
    const item: GuessFeedItem = { id: randomUUID(), playerId, text: correct ? null : text, correct, points, at };
    r.guesses.push(item);
    if (correct) {
      r.correct.push({ playerId, points, at });
      p.score += points;
      p.correctGuesses += 1;
      this.deps.persistence.scoreAwarded({
        gameId: this.game!.id,
        roundId: r.id,
        playerId,
        points,
        reason: first ? 'first_correct' : 'correct',
        at,
      });
    } else {
      tried.add(norm);
      r.tried.set(playerId, tried);
    }
    this.deps.persistence.guessMade({ id: item.id, roundId: r.id, playerId, text, correct, points, at });
    this.deps.onNotify(this, 'guess:result', { playerId, name: p.name, correct, points, first });
    if (correct) {
      this.deps.onNotify(this, 'score:update', { scores: this.scoreList() });
      if (this.settings.endRule === 'first_correct') {
        this.endRound('first_correct');
      } else {
        this.checkAllCorrect();
      }
    }
    this.changed();
    return { correct, points };
  }

  // ------------------------------------------------------------------ 誰是臥底

  /** Living players describe their own word. Can be changed until voting starts. */
  submitImpostorAnswer(playerId: string, rawText: string) {
    const { r, imp } = this.mustImpostorRound();
    if (r.phase !== 'answering') throw E.wrongPhase();
    if (!imp.participants.includes(playerId)) throw E.notParticipant();
    if (!imp.alive.has(playerId)) throw E.notAlive();
    const text = sanitizeText(rawText, LIMITS.impostorAnswerMax);
    if (!normalizeAnswer(text)) throw E.emptyText();
    // Nobody may simply write their own word (checked the same way for civilians and spies,
    // so a rejection reveals nothing about which word you hold).
    if (leaksWord(text, imp.words.get(playerId) ?? '')) throw E.answerTooClose();
    const first = !imp.descriptions.has(playerId);
    imp.descriptions.set(playerId, text);
    if (first) this.deps.onNotify(this, 'impostor:answered', { playerId });
    this.checkImpostorProgress();
    this.changed();
  }

  /** Living players vote for who to send out. Can be changed until everyone has voted. */
  castVote(playerId: string, targetId: string) {
    const { r, imp } = this.mustImpostorRound();
    if (r.phase !== 'voting') throw E.wrongPhase();
    if (!imp.participants.includes(playerId)) throw E.notParticipant();
    if (!imp.alive.has(playerId)) throw E.notAlive();
    if (targetId === playerId) throw E.cannotVoteSelf();
    if (!imp.alive.has(targetId)) throw E.invalidVoteTarget();
    const first = !imp.votes.has(playerId);
    imp.votes.set(playerId, targetId);
    if (first) this.deps.onNotify(this, 'impostor:voted', { playerId });
    this.checkImpostorProgress();
    this.changed();
  }

  /** Host may skip the results screen. */
  nextRound(playerId: string) {
    this.mustHost(playerId);
    const r = this.mustRound();
    if (r.phase !== 'reveal') throw E.wrongPhase();
    this.advance();
  }

  /** Host returns a finished room to the lobby for another game. */
  restart(playerId: string) {
    this.mustHost(playerId);
    if (this.status !== 'finished') throw E.wrongPhase();
    this.resetToLobby(true);
  }

  // ------------------------------------------------------------------ views

  viewFor(playerId: string): RoomView {
    const r = this.currentRound;
    const players: PublicPlayer[] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      online: p.online,
      ready: p.ready,
      isHost: p.id === this.hostId,
      // Impostor mode: roles are secret, so none are published.
      role: this.status === 'playing' && r && !r.imp ? (r.setterId === p.id ? 'setter' : 'guesser') : null,
      score: p.score,
      correctGuesses: p.correctGuesses,
      setterRounds: p.setterRounds,
      joinedMidGame: p.joinedMidGame,
    }));

    let round: RoundView | null = null;
    if (this.status === 'playing' && r) {
      round = {
        index: r.index,
        total: this.totalRounds,
        setterId: r.setterId,
        phase: r.phase,
        phaseEndsAt: r.phaseEndsAt,
        // Copies so that serialization never shares mutable state.
        questions: r.questions.map((q) => ({ ...q, reply: q.reply ? { ...q.reply } : null })),
        guesses: r.guesses.map((g) => ({ ...g })),
        myGuessCount: r.guessCounts.get(playerId) ?? 0,
        iAmCorrect: r.correct.some((c) => c.playerId === playerId),
      };
      if (r.setterId === playerId && r.answer !== null && r.phase !== 'reveal') {
        round.mySecret = { answer: r.answer, alternatives: [...r.alternatives] };
      }
      if (r.phase === 'reveal' && r.summary) {
        round.summary = r.summary;
        // After reveal, correct guess texts can be shown as the answer itself.
      }
      if (r.imp) round.impostor = this.impostorViewFor(r, r.imp, playerId);
    }

    return {
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      settings: { ...this.settings },
      players,
      meId: playerId,
      round,
      history: this.history,
      standings: this.standings,
      serverNow: this.now(),
    };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.game?.deck?.close();
    this.clearPhaseTimer();
    this.cancelEmptyTimer();
    for (const p of this.players.values()) this.clearPlayerTimers(p);
    this.deps.persistence.roomStatus({ id: this.id, status: 'closed' });
  }

  // ------------------------------------------------------------------ internals

  private beginRound(index: number) {
    const g = this.game!;
    // Skip turns of players who are no longer in the room.
    while (index < g.rotation.length && !this.players.has(g.rotation[index])) index++;
    if (index >= g.rotation.length) {
      this.endGame();
      return;
    }
    g.roundIndex = index;
    const setterId = g.rotation[index];
    const round: RoundState = {
      id: randomUUID(),
      index,
      setterId,
      phase: 'setting',
      phaseEndsAt: 0,
      answer: null,
      alternatives: [],
      accepted: new Set(),
      questions: [],
      guesses: [],
      guessCounts: new Map(),
      tried: new Map(),
      correct: [],
      summary: null,
    };
    g.round = round;
    this.setPhase(round, 'setting', this.settings.setterSeconds * 1000);
    this.deps.persistence.roundStarted({ id: round.id, gameId: g.id, index, setterPlayerId: setterId, startedAt: this.now() });
    const setter = this.players.get(setterId)!;
    this.deps.onNotify(this, 'game:update', { phase: 'setting', roundIndex: index, phaseEndsAt: round.phaseEndsAt });
    if (!setter.online) this.scheduleSetterGrace(setter);
    this.changed();
  }

  private setPhase(r: RoundState, phase: RoundPhase, ms: number) {
    this.clearPhaseTimer();
    r.phase = phase;
    r.phaseEndsAt = this.now() + ms;
    this.phaseTimer = setTimeout(() => {
      this.phaseTimer = null;
      if (this.destroyed || this.currentRound !== r) return;
      if (phase === 'setting') this.endRound('setter_timeout');
      else if (phase === 'asking') this.endRound('timeout');
      else if (phase === 'answering') this.startVoting(r);
      else if (phase === 'voting') this.resolveVotes(r);
      else if (phase === 'eliminated') this.startImpostorTurn(r);
      else if (phase === 'reveal') this.advance();
    }, ms);
    if (phase !== 'setting') {
      this.deps.onNotify(this, 'game:update', { phase, roundIndex: r.index, phaseEndsAt: r.phaseEndsAt });
    }
  }

  private endRound(reason: RoundEndReason, opts: { advance?: boolean } = {}) {
    const r = this.currentRound;
    if (!r || r.phase === 'reveal') return; // never end the same round twice
    const setter = this.players.get(r.setterId);
    let setterPoints = 0;
    if (setter && r.answer !== null && COMPLETED_REASONS.includes(reason)) {
      setterPoints = SCORING.setterComplete;
      setter.score += setterPoints;
      setter.setterRounds += 1;
      this.deps.persistence.scoreAwarded({
        gameId: this.game!.id,
        roundId: r.id,
        playerId: setter.id,
        points: setterPoints,
        reason: 'setter_complete',
        at: this.now(),
      });
    }
    const nameOf = (id: string) => this.players.get(id)?.name ?? '（已離開）';
    r.summary = {
      index: r.index,
      setterId: r.setterId,
      setterName: nameOf(r.setterId),
      answer: r.answer,
      alternatives: [...r.alternatives],
      endReason: reason,
      correct: r.correct.map((c) => ({ ...c, name: nameOf(c.playerId) })),
      setterPoints,
      questionCount: r.questions.length,
      guessCount: r.guesses.length,
    };
    this.history.push(r.summary);
    this.deps.persistence.roundEnded({
      id: r.id,
      answer: r.answer,
      alternatives: r.alternatives,
      endReason: reason,
      endedAt: this.now(),
    });
    if (opts.advance === false) {
      r.phase = 'reveal';
      this.clearPhaseTimer();
    } else {
      this.setPhase(r, 'reveal', this.timing.revealMs);
    }
    this.deps.onNotify(this, 'round:end', { summary: r.summary });
    this.deps.onNotify(this, 'score:update', { scores: this.scoreList() });
    this.changed();
  }

  private endCurrentRound(reason: RoundEndReason, opts: { advance?: boolean } = {}) {
    const r = this.currentRound;
    if (r?.imp) this.finishImpostorRound(r, reason, opts);
    else this.endRound(reason, opts);
  }

  private advance() {
    const g = this.game;
    if (!g || this.status !== 'playing') return;
    if (g.mode === 'impostor') this.beginImpostorRound(g.roundIndex + 1);
    else this.beginRound(g.roundIndex + 1);
  }

  // ------------------------------------------------------------------ impostor internals

  private startImpostorGame() {
    const total = this.settings.impostorRounds;
    for (const p of this.players.values()) {
      p.score = 0;
      p.correctGuesses = 0;
      p.setterRounds = 0;
      p.impostorPicks = 0;
      p.joinedMidGame = false;
    }
    this.history = [];
    this.standings = null;
    this.status = 'playing';
    // Word pairs for every game are requested now (in batches), before the first game starts.
    const deck = this.content.createDeck({ rounds: total, categories: this.settings.categories });
    this.game = { id: randomUUID(), mode: 'impostor', rotation: [], total, roundIndex: -1, round: null, deck };
    this.deps.persistence.roomStatus({ id: this.id, status: 'playing' });
    this.deps.persistence.gameStarted({
      id: this.game.id,
      roomId: this.id,
      settings: this.settings,
      totalRounds: total,
      startedAt: this.now(),
    });
    this.deps.onNotify(this, 'game:start', { totalRounds: total, order: [] });
    this.beginImpostorRound(0);
  }

  private beginImpostorRound(index: number) {
    const g = this.game!;
    if (index >= g.total) {
      this.endGame();
      return;
    }
    g.roundIndex = index;
    const round: RoundState = {
      id: randomUUID(),
      index,
      setterId: '',
      phase: 'preparing',
      phaseEndsAt: this.now() + this.content.waitMs,
      answer: null,
      alternatives: [],
      accepted: new Set(),
      questions: [],
      guesses: [],
      guessCounts: new Map(),
      tried: new Map(),
      correct: [],
      summary: null,
      imp: {
        content: null,
        participants: [],
        impostors: new Set(),
        words: new Map(),
        alive: new Set(),
        eliminated: [],
        turn: 0,
        maxTurns: 0,
        turnAlive: [],
        descriptions: new Map(),
        votes: new Map(),
        turns: [],
        lastEliminatedId: null,
        correctVotes: new Map(),
        civiliansOut: 0,
      },
    };
    g.round = round;
    this.clearPhaseTimer();
    this.deps.persistence.roundStarted({ id: round.id, gameId: g.id, index, setterPlayerId: null, startedAt: this.now() });
    this.deps.onNotify(this, 'game:update', { phase: 'preparing', roundIndex: index, phaseEndsAt: round.phaseEndsAt });
    this.changed();
    const deck = g.deck!;
    deck
      .next()
      .then((content) => {
        if (this.destroyed || this.currentRound !== round || round.phase !== 'preparing') return;
        this.startImpostorPlay(round, content);
      })
      .catch((err) => {
        log.error('content: could not prepare a game', err);
        if (!this.destroyed && this.currentRound === round) this.endGame();
      });
  }

  /** Deal the words: civilians get one word, the spies a very similar one. Nobody is told which. */
  private startImpostorPlay(r: RoundState, pair: RoundContent) {
    const imp = r.imp!;
    imp.participants = [...this.players.keys()];
    if (imp.participants.length < IMPOSTOR_MIN_PLAYERS) {
      this.endGame();
      return;
    }
    // Either word of a pair can be the spy word, so the fallback bank stays unpredictable.
    const content =
      this.content.random() < 0.5 ? pair : { ...pair, civilianWord: pair.spyWord, spyWord: pair.civilianWord };
    imp.content = content;
    r.answer = content.civilianWord;
    r.alternatives = [content.spyWord];
    for (const id of this.pickImpostors(imp.participants)) imp.impostors.add(id);
    for (const id of imp.participants) imp.words.set(id, imp.impostors.has(id) ? content.spyWord : content.civilianWord);
    imp.alive = new Set(imp.participants);
    // Every turn normally sends one player out; ties can stall, so the spies win if time runs out.
    imp.maxTurns = imp.participants.length;
    this.deps.onNotify(this, 'round:start', {
      index: r.index,
      total: this.totalRounds,
      setterId: '',
      setterName: '',
      phaseEndsAt: this.now() + this.settings.answerSeconds * 1000,
    });
    this.startImpostorTurn(r);
  }

  private startImpostorTurn(r: RoundState) {
    const imp = r.imp!;
    if (r.phase === 'reveal') return;
    if (imp.turn >= imp.maxTurns) {
      this.finishImpostorRound(r, 'spies_win');
      return;
    }
    imp.turn++;
    imp.turnAlive = imp.participants.filter((id) => imp.alive.has(id));
    imp.descriptions = new Map();
    imp.votes = new Map();
    imp.lastEliminatedId = null;
    this.setPhase(r, 'answering', this.settings.answerSeconds * 1000);
    this.changed();
  }

  /** Spies are always a minority; players picked less often so far are picked first. */
  private pickImpostors(participants: string[]): string[] {
    const n = participants.length;
    const k = Math.max(1, Math.min(this.settings.impostorCount, Math.floor((n - 1) / 2)));
    const ranked = shuffle([...participants]).sort(
      (a, b) => (this.players.get(a)?.impostorPicks ?? 0) - (this.players.get(b)?.impostorPicks ?? 0),
    );
    const picked = ranked.slice(0, k);
    for (const id of picked) this.players.get(id)!.impostorPicks++;
    return picked;
  }

  private startVoting(r: RoundState) {
    if (r.phase !== 'answering') return;
    this.setPhase(r, 'voting', this.settings.voteSeconds * 1000);
    this.changed();
  }

  /** Most votes is out (a tie sends nobody out). Their role stays secret until the game ends. */
  private resolveVotes(r: RoundState) {
    if (r.phase !== 'voting') return;
    const imp = r.imp!;
    const tally = new Map<string, number>();
    for (const [voter, target] of imp.votes) {
      if (!imp.alive.has(voter) || !imp.alive.has(target)) continue;
      tally.set(target, (tally.get(target) ?? 0) + 1);
      if (!imp.impostors.has(voter) && imp.impostors.has(target)) {
        imp.correctVotes.set(voter, (imp.correctVotes.get(voter) ?? 0) + 1);
      }
    }
    let top = 0;
    let leaders: string[] = [];
    for (const [id, n] of tally) {
      if (n > top) {
        top = n;
        leaders = [id];
      } else if (n === top) leaders.push(id);
    }
    const out = leaders.length === 1 ? leaders[0] : null;
    imp.turns.push({
      turn: imp.turn,
      descriptions: imp.turnAlive.map((id) => ({ playerId: id, text: imp.descriptions.get(id) ?? null })),
      votes: [...imp.votes].map(([voterId, targetId]) => ({ voterId, targetId })),
      eliminatedId: out,
    });
    imp.lastEliminatedId = out;
    if (out) {
      imp.alive.delete(out);
      imp.eliminated.push({ playerId: out, turn: imp.turn });
      if (!imp.impostors.has(out)) imp.civiliansOut++;
    }
    const p = out ? this.players.get(out) : undefined;
    this.deps.onNotify(this, 'impostor:eliminated', { playerId: out, name: p?.name ?? null });
    if (this.finishIfDecided(r)) return;
    this.setPhase(r, 'eliminated', ELIMINATED_SECONDS * 1000);
    this.changed();
  }

  /** Civilians win when every spy is out; spies win once they are no longer outnumbered. */
  private impostorWinner(imp: ImpostorState): 'civilians' | 'spies' | null {
    let spies = 0;
    for (const id of imp.alive) if (imp.impostors.has(id)) spies++;
    const civilians = imp.alive.size - spies;
    if (spies === 0) return 'civilians';
    if (spies >= civilians) return 'spies';
    return null;
  }

  private finishIfDecided(r: RoundState): boolean {
    const winner = this.impostorWinner(r.imp!);
    if (!winner) return false;
    this.finishImpostorRound(r, winner === 'civilians' ? 'civilians_win' : 'spies_win');
    return true;
  }

  /** A player left mid-game: they are out (without a vote), which can decide the game. */
  private impostorPlayerLeft(r: RoundState, imp: ImpostorState, playerId: string) {
    if (r.phase === 'reveal' || r.phase === 'preparing' || !imp.alive.has(playerId)) {
      this.checkImpostorProgress();
      return;
    }
    imp.alive.delete(playerId);
    imp.eliminated.push({ playerId, turn: imp.turn });
    imp.votes.delete(playerId);
    for (const [voter, target] of imp.votes) if (target === playerId) imp.votes.delete(voter);
    if (this.finishIfDecided(r)) return;
    this.checkImpostorProgress();
  }

  /** Advance automatically once every living online player has described / voted. */
  private checkImpostorProgress() {
    const r = this.currentRound;
    const imp = r?.imp;
    if (!r || !imp || (r.phase !== 'answering' && r.phase !== 'voting')) return;
    const active = imp.participants.filter((id) => imp.alive.has(id) && this.players.get(id)?.online);
    if (!active.length) return;
    const done = r.phase === 'answering' ? imp.descriptions : imp.votes;
    if (active.every((id) => done.has(id))) {
      if (r.phase === 'answering') this.startVoting(r);
      else this.resolveVotes(r);
    }
  }

  private finishImpostorRound(r: RoundState, reason: RoundEndReason, opts: { advance?: boolean } = {}) {
    const imp = r.imp!;
    if (r.phase === 'reveal') return;
    const nameOf = (id: string) => this.players.get(id)?.name ?? '（已離開）';
    const winner = reason === 'civilians_win' ? 'civilians' : reason === 'spies_win' ? 'spies' : null;
    const points: ImpostorSummary['points'] = [];
    const content = imp.content;
    if (winner && content) {
      const award = (playerId: string, pts: number, why: ImpostorScoreReason) => {
        if (pts <= 0) return;
        points.push({ playerId, points: pts, reason: why });
        const p = this.players.get(playerId);
        if (!p) return;
        p.score += pts;
        this.deps.persistence.scoreAwarded({ gameId: this.game!.id, roundId: r.id, playerId, points: pts, reason: why, at: this.now() });
      };
      const civilians = imp.participants.filter((id) => !imp.impostors.has(id));
      for (const [voter, n] of imp.correctVotes) {
        award(voter, n * IMPOSTOR_SCORING.correctVote, 'correct_vote');
        const p = this.players.get(voter);
        if (p) p.correctGuesses += n;
      }
      for (const id of imp.impostors) award(id, imp.civiliansOut * IMPOSTOR_SCORING.civilianOut, 'civilian_out');
      if (winner === 'civilians') for (const id of civilians) award(id, IMPOSTOR_SCORING.civiliansWin, 'civilians_win');
      else for (const id of imp.impostors) award(id, IMPOSTOR_SCORING.spiesWin, 'spies_win');
    }
    if (content) {
      for (const id of imp.impostors) {
        const p = this.players.get(id);
        if (p) p.setterRounds += 1;
      }
    }
    const summary: RoundSummary = {
      index: r.index,
      setterId: '',
      setterName: 'AI 出題',
      answer: content?.civilianWord ?? null,
      alternatives: content ? [content.spyWord] : [],
      endReason: reason,
      correct: [],
      setterPoints: 0,
      questionCount: imp.turns.length,
      guessCount: imp.turns.reduce((n, t) => n + t.votes.length, 0),
    };
    if (content) {
      const outTurn = new Map(imp.eliminated.map((e) => [e.playerId, e.turn]));
      summary.impostor = {
        category: content.category,
        categoryLabel: categoryLabel(content.category),
        civilianWord: content.civilianWord,
        spyWord: content.spyWord,
        source: content.source,
        winner,
        impostors: [...imp.impostors].map((id) => ({ playerId: id, name: nameOf(id) })),
        players: imp.participants.map((id) => ({
          playerId: id,
          name: nameOf(id),
          word: imp.words.get(id) ?? '',
          spy: imp.impostors.has(id),
          eliminatedTurn: outTurn.get(id) ?? null,
        })),
        turns: imp.turns.map((t) => ({ ...t, descriptions: t.descriptions.map((d) => ({ ...d })), votes: t.votes.map((v) => ({ ...v })) })),
        points,
      };
    }
    r.summary = summary;
    this.history.push(summary);
    this.deps.persistence.roundEnded({
      id: r.id,
      answer: summary.answer,
      alternatives: summary.alternatives,
      endReason: reason,
      endedAt: this.now(),
      impostor: content ? { category: content.category, source: content.source, impostorIds: [...imp.impostors] } : undefined,
    });
    if (opts.advance === false) {
      r.phase = 'reveal';
      this.clearPhaseTimer();
    } else {
      this.setPhase(r, 'reveal', this.timing.revealMs);
    }
    this.deps.onNotify(this, 'round:end', { summary });
    this.deps.onNotify(this, 'score:update', { scores: this.scoreList() });
    this.changed();
  }

  private impostorViewFor(r: RoundState, imp: ImpostorState, playerId: string): ImpostorRoundView {
    const ready = !!imp.content && r.phase !== 'preparing';
    const participant = imp.participants.includes(playerId);
    const open = r.phase === 'voting' || r.phase === 'eliminated' || r.phase === 'reveal';
    return {
      myRole: !ready ? null : participant ? 'player' : 'spectator',
      // Only ever your own word, and never whether it is the spy word.
      myWord: ready && participant ? imp.words.get(playerId) ?? null : null,
      alive: imp.alive.has(playerId),
      categoryLabel: ready ? categoryLabel(imp.content!.category) : null,
      source: ready ? imp.content!.source : null,
      impostorCount: imp.impostors.size,
      turn: imp.turn,
      maxTurns: imp.maxTurns,
      participants: [...imp.participants],
      aliveIds: imp.participants.filter((id) => imp.alive.has(id)),
      eliminated: imp.eliminated.map((e) => ({ ...e })),
      pastTurns: imp.turns.map((t) => ({ ...t, descriptions: t.descriptions.map((d) => ({ ...d })), votes: t.votes.map((v) => ({ ...v })) })),
      descriptions: imp.turnAlive.map((id) => ({
        playerId: id,
        submitted: imp.descriptions.has(id),
        text: open || id === playerId ? imp.descriptions.get(id) ?? null : null,
      })),
      voted: imp.turnAlive.filter((id) => imp.votes.has(id)),
      myVote: imp.votes.get(playerId) ?? null,
      lastEliminatedId: r.phase === 'eliminated' ? imp.lastEliminatedId : null,
    };
  }

  private mustImpostorRound(): { r: RoundState; imp: ImpostorState } {
    const r = this.mustRound();
    if (!r.imp) throw E.wrongPhase();
    return { r, imp: r.imp };
  }

  private endGame() {
    if (this.status !== 'playing') return;
    this.clearPhaseTimer();
    this.game?.deck?.close();
    this.status = 'finished';
    const sorted = [...this.players.values()].sort(
      (a, b) => b.score - a.score || b.correctGuesses - a.correctGuesses || a.joinedAt - b.joinedAt,
    );
    let rank = 0;
    let prev: number | null = null;
    this.standings = sorted.map((p, i) => {
      if (p.score !== prev) rank = i + 1;
      prev = p.score;
      return {
        playerId: p.id,
        name: p.name,
        avatar: p.avatar,
        score: p.score,
        correctGuesses: p.correctGuesses,
        setterRounds: p.setterRounds,
        rank,
      };
    });
    for (const p of this.players.values()) p.ready = false;
    if (this.game) {
      this.game.round = null;
      this.deps.persistence.gameEnded({ id: this.game.id, endedAt: this.now(), standings: this.standings });
    }
    this.deps.persistence.roomStatus({ id: this.id, status: 'finished' });
    this.deps.onNotify(this, 'game:end', { standings: this.standings });
    // Offline players in a finished room are cleaned up like in the lobby.
    for (const p of this.players.values()) if (!p.online) this.scheduleOfflineHandling(p);
    this.changed();
  }

  private resetToLobby(notify = true) {
    this.clearPhaseTimer();
    this.game?.deck?.close();
    this.status = 'lobby';
    this.game = null;
    this.history = [];
    this.standings = null;
    for (const p of this.players.values()) {
      p.score = 0;
      p.correctGuesses = 0;
      p.setterRounds = 0;
      p.ready = false;
      p.joinedMidGame = false;
    }
    this.deps.persistence.roomStatus({ id: this.id, status: 'lobby' });
    if (notify) {
      this.deps.onNotify(this, 'game:update', { phase: null, roundIndex: null, phaseEndsAt: null });
      this.changed();
    }
  }

  private checkAllCorrect() {
    const r = this.currentRound;
    if (!r || r.imp || r.phase !== 'asking' || r.correct.length === 0) return;
    if (this.settings.endRule !== 'all_correct') return;
    const correctIds = new Set(r.correct.map((c) => c.playerId));
    const guessers = [...this.players.values()].filter((p) => p.id !== r.setterId && p.online);
    if (guessers.length > 0 && guessers.every((p) => correctIds.has(p.id))) {
      this.endRound('all_correct');
    }
  }

  private scheduleOfflineHandling(p: PlayerState) {
    if (this.status !== 'playing') {
      p.timers.push(
        setTimeout(() => {
          if (!this.destroyed && !p.online && this.players.get(p.id) === p) this.removePlayer(p.id);
        }, this.timing.lobbyGraceMs),
      );
    } else {
      const r = this.currentRound;
      if (r && r.setterId === p.id && r.phase !== 'reveal') this.scheduleSetterGrace(p);
    }
    if (this.hostId === p.id) {
      p.timers.push(
        setTimeout(() => {
          if (!this.destroyed && !p.online && this.hostId === p.id) {
            this.transferHost();
            this.changed();
          }
        }, this.timing.hostGraceMs),
      );
    }
  }

  private scheduleSetterGrace(p: PlayerState) {
    const r = this.currentRound!;
    p.timers.push(
      setTimeout(() => {
        if (this.destroyed || p.online || this.currentRound !== r || r.phase === 'reveal') return;
        this.endRound(r.phase === 'setting' ? 'setter_timeout' : 'setter_left');
      }, this.timing.setterGraceMs),
    );
  }

  private transferHost() {
    const candidates = [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    const next = candidates.find((p) => p.online && p.id !== this.hostId) ?? candidates.find((p) => p.id !== this.hostId);
    if (!next) return;
    const prevId = this.hostId;
    this.hostId = next.id;
    if (this.players.has(prevId)) this.deps.persistence.playerUpdated({ id: prevId, isHost: false });
    this.deps.persistence.playerUpdated({ id: next.id, isHost: true });
    this.deps.onNotify(this, 'room:host', { playerId: next.id, name: next.name });
  }

  private startEmptyTimer() {
    this.cancelEmptyTimer();
    this.emptyTimer = setTimeout(() => {
      if (this.onlineCount === 0 && !this.destroyed) {
        this.destroy();
        this.deps.onEmpty(this);
      }
    }, this.timing.emptyRoomMs);
  }

  private cancelEmptyTimer() {
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
  }

  private clearPhaseTimer() {
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.phaseTimer = null;
  }

  private clearPlayerTimers(p: PlayerState) {
    for (const t of p.timers) clearTimeout(t);
    p.timers = [];
  }

  private scoreList() {
    return [...this.players.values()].map((p) => ({ playerId: p.id, score: p.score }));
  }

  private changed() {
    if (!this.destroyed) this.deps.onChange(this);
  }

  private mustPlayer(id: string): PlayerState {
    const p = this.players.get(id);
    if (!p) throw E.notInRoom();
    return p;
  }

  private mustHost(id: string) {
    this.mustPlayer(id);
    if (this.hostId !== id) throw E.notHost();
  }

  private mustRound(): RoundState {
    if (this.status !== 'playing' || !this.game?.round) throw E.notPlaying();
    return this.game.round;
  }

  private cleanName(raw: string): string {
    const name = sanitizeText(raw, LIMITS.nameMax);
    return name || '玩家';
  }

  private uniqueName(name: string, selfId?: string): string {
    const taken = new Set([...this.players.values()].filter((p) => p.id !== selfId).map((p) => p.name));
    if (!taken.has(name)) return name;
    for (let i = 2; ; i++) {
      const suffix = ` ${i}`;
      const candidate = Array.from(name).slice(0, LIMITS.nameMax - suffix.length).join('') + suffix;
      if (!taken.has(candidate)) return candidate;
    }
  }
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
