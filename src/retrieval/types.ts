import type { GenerateOptions, LlmRuntime, StreamChunk } from '@deepseek-ai/dsh-llm';
import type { Evidence, MemoryDecision, MemoryFact, MemoryRead } from '../memory/types.js';

export type { RerankConfig, SemanticConfig } from './config.js';

export interface RankedKey {
  key: string;
  score: number;
}

export type TurnRead = MemoryRead & { text: string };

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'dsh-mind-mem-plugin': true;
  }
}

export type StreamPart = StreamChunk;

export interface ModelRoute {
  provider?: string;
  model?: string;
  sessionId?: GenerateOptions['sessionId'];
  signal?: AbortSignal;
  timeoutMs?: number;
  llm?: Pick<LlmRuntime, 'stream'>;
}

export type PlannedFact = Required<
  Pick<MemoryFact, 'key' | 'value' | 'quote' | 'cue' | 'kind' | 'mode'>
>;

// Selection can abstain before consulting the store or return tentative passages.
export type RecallDecision = Omit<Partial<MemoryDecision>, 'evidence'> &
  Pick<MemoryDecision, 'action' | 'reason'> & {
    evidence: (Evidence & { excerpt?: string })[];
    intent?: string;
    rateChecked?: boolean;
  };

export interface TurnPlan {
  facts: PlannedFact[];
  keys: string[];
  use: 'explicit' | 'adapt' | 'clarify' | 'skip';
  intent: string;
}
