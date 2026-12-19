import type { ContentCategory, ContentSource, RoomSettings, RoundEndReason, QuestionItem, Standing, YesNo } from '@shared/types';

/**
 * Persistence port used by the game engine. Every call is fire-and-forget:
 * gameplay never waits on (or fails because of) the database.
 */
export interface Persistence {
  readonly enabled: boolean;
  roomCreated(r: { id: string; code: string; settings: RoomSettings; createdAt: number }): void;
  playerJoined(p: {
    id: string;
    roomId: string;
    profileId: string | null;
    name: string;
    avatar: string;
    isHost: boolean;
    joinedAt: number;
  }): void;
  playerUpdated(p: { id: string; name?: string; avatar?: string; isHost?: boolean; leftAt?: number }): void;
  roomSettingsUpdated(r: { id: string; settings: RoomSettings }): void;
  roomStatus(r: { id: string; status: 'lobby' | 'playing' | 'finished' | 'closed' }): void;
  gameStarted(g: { id: string; roomId: string; settings: RoomSettings; totalRounds: number; startedAt: number }): void;
  roundStarted(r: { id: string; gameId: string; index: number; setterPlayerId: string | null; startedAt: number }): void;
  questionAsked(q: { roundId: string; question: QuestionItem }): void;
  questionReplied(q: { id: string; yesno?: YesNo; text?: string; repliedAt: number }): void;
  guessMade(g: {
    id: string;
    roundId: string;
    playerId: string;
    text: string;
    correct: boolean;
    points: number;
    at: number;
  }): void;
  roundEnded(r: {
    id: string;
    answer: string | null;
    alternatives: string[];
    endReason: RoundEndReason;
    endedAt: number;
    /** Impostor mode: the generated content and who the impostors were. */
    impostor?: {
      category: ContentCategory;
      question: string;
      hint: string;
      source: ContentSource;
      impostorIds: string[];
    };
  }): void;
  scoreAwarded(s: {
    gameId: string;
    roundId: string;
    playerId: string;
    points: number;
    reason: 'first_correct' | 'correct' | 'setter_complete' | 'correct_vote' | 'impostor_escape' | 'impostor_steal';
    at: number;
  }): void;
  gameEnded(g: { id: string; endedAt: number; standings: Standing[] }): void;
  /** Recently revealed AI-mode answers (oldest first), used to avoid repeats after a restart. */
  loadRecentAnswers(limit: number): Promise<string[]>;
  /** Resolves when every queued write has been attempted. */
  flush(): Promise<void>;
  close(): Promise<void>;
}

export class NoopPersistence implements Persistence {
  readonly enabled = false;
  roomCreated() {}
  playerJoined() {}
  playerUpdated() {}
  roomSettingsUpdated() {}
  roomStatus() {}
  gameStarted() {}
  roundStarted() {}
  questionAsked() {}
  questionReplied() {}
  guessMade() {}
  roundEnded() {}
  scoreAwarded() {}
  gameEnded() {}
  async loadRecentAnswers() {
    return [];
  }
  async flush() {}
  async close() {}
}
