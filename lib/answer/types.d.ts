/** A quotation already filtered for visibility, correction, and deletion. */
export interface Evidence {
    quote?: string;
    id?: string;
    at?: number;
    sourceForm?: string;
    text?: string;
}
export interface MemoryItem {
    action: string;
    value: string;
    key?: string;
    kind?: string;
    mode?: string;
    version?: string;
    cue?: string;
    evidence?: Evidence[];
}
/** Payload passed from the DSH adapter to the answer reader. */
export interface AnswerContext {
    action?: string;
    reason?: string;
    operation?: string;
    memory?: string;
    items?: MemoryItem[];
    evidence?: Evidence[];
    tentative?: boolean;
    tentativeIntent?: string;
    selectedSources?: boolean;
    rateChecked?: boolean;
    sourceOrder?: string;
    attributed?: boolean;
    verifiedSchedule?: {
        question: string;
        answer: string;
        period?: boolean;
    };
    verifiedHandoff?: {
        question: string;
        answer: string;
    };
    verifiedLink?: {
        question: string;
        answer: string;
    };
    verifiedCalculation?: string;
    verifiedDialogue?: {
        question: string;
        answer: string;
        namedSpeaker?: boolean;
    };
    verifiedBehavior?: MemoryItem & {
        grounding: string;
        spokenAgreement?: boolean;
        literalTrigger?: boolean;
        verifiedScene?: boolean;
    };
}
export interface GroundedCandidate {
    kind: 'behavior' | 'verbatim' | 'fact' | 'boundary' | 'permission_clarification' | 'document_field' | 'attributed_fact' | 'handoff' | 'linked_fact' | 'schedule_period' | 'weekday_schedule';
    certainty: 'direct';
    answer: string;
    value: string;
    key?: string | null;
    obsolete: string[];
    mayReplace?: string[];
    speakNow?: boolean;
    relation?: string;
    predicate?: string;
    otherValues?: string[];
    genericLabels?: string[];
}
