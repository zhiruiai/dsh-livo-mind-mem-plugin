import type { EngineOptions } from '../memory/types.js';
import type { EvidenceSelector, SemanticConfig } from '../retrieval/config.js';
export interface Config extends EngineOptions {
    dbPath?: string;
    userId?: string;
    roleId?: string;
    /** Only register /mindmem. No automatic capture or model-facing hooks. */
    commandsOnly?: boolean;
    /** Allow explicit /mindmem flow commands in private sessions. */
    workflows?: boolean;
    episodes?: boolean;
    captureEpisodes?: 'conversation';
    speakerWriteReceipts?: boolean;
    reasoner?: boolean;
    mind?: boolean;
    /** False keeps local evidence only. Adaptive also reviews competing private records. */
    evidenceSelector?: EvidenceSelector;
    extractiveRecall?: boolean;
    semantic?: SemanticConfig;
}
