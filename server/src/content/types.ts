import type { ContentCategory, ContentSource } from '@shared/types';

/** A fully validated word pair for one game of 誰是臥底. */
export interface RoundContent {
  id: string;
  category: ContentCategory;
  /** Word given to the civilians (most players). */
  civilianWord: string;
  /** Very similar word given to the spies. Players are never told which word they hold. */
  spyWord: string;
  source: ContentSource;
}

/** Unvalidated content as produced by a generator (AI or fallback bank). */
export interface ContentCandidate {
  category: string;
  civilianWord: string;
  spyWord: string;
}

export interface GenerationRequest {
  /** One category per pair to generate, in order. */
  slots: ContentCategory[];
  /** Words that must not be produced (recently used). */
  avoidWords: string[];
}

/** Pluggable generator so other AI providers or content sources can be added later. */
export interface ContentGenerator {
  readonly name: string;
  generate(req: GenerationRequest, signal?: AbortSignal): Promise<ContentCandidate[]>;
}
