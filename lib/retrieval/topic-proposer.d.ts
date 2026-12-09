import type { ModelRoute } from './types.js';
type TopicEvent = {
    id: string;
    text: string;
};
type TopicProposal = {
    cue: string;
    kind: 'fact';
    sourceIds: string[];
};
export declare function topicProposer({ llm, provider, model, sessionId, signal, timeoutMs, }: ModelRoute): ({ events, signal: turnSignal, }: {
    events: TopicEvent[];
    signal?: AbortSignal;
}) => Promise<TopicProposal[]>;
export {};
