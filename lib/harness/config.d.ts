import type { EngineOptions } from '../memory/types.js';
import type { SemanticConfig } from '../retrieval/config.js';
export interface Config extends EngineOptions {
    dbPath?: string;
    userId?: string;
    roleId?: string;
    episodes?: boolean;
    captureEpisodes?: 'conversation';
    speakerWriteReceipts?: boolean;
    reasoner?: boolean;
    mind?: boolean;
    extractiveRecall?: boolean;
    semantic?: SemanticConfig;
}
