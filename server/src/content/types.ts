import type { ContentCategory, ContentSource } from '@shared/types';

/** A fully validated piece of round content. */
export interface RoundContent {
  id: string;
  /** The secret answer (Traditional Chinese, Taiwan). Never sent to impostors. */
  answer: string;
  /** Other spellings / names accepted when an impostor guesses the secret. */
  alternatives: string[];
  category: ContentCategory;
  /** Public question everyone answers; must not reveal the answer. */
  question: string;
  /** Category hint shown to impostors; must not reveal the answer. */
  hint: string;
  source: ContentSource;
}

/** Unvalidated content as produced by a generator (AI or fallback bank). */
export interface ContentCandidate {
  category: string;
  answer: string;
  alternatives?: string[];
  question: string;
  hint: string;
}

export interface GenerationRequest {
  /** One category per item to generate, in order. */
  slots: ContentCategory[];
  /** Answers that must not be produced (recently used). */
  avoidAnswers: string[];
  /** Recently used public questions, so the generator varies its question structure. */
  avoidQuestions: string[];
}

/** Pluggable generator so other AI providers or content sources can be added later. */
export interface ContentGenerator {
  readonly name: string;
  generate(req: GenerationRequest, signal?: AbortSignal): Promise<ContentCandidate[]>;
}
