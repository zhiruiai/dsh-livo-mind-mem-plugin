import type { EngineOptions } from '../memory/types.js';
import type { SemanticConfig } from '../retrieval/config.js';
export interface Config extends EngineOptions {
    dbPath?: string;
    userId?: string;
    roleId?: string;
    episodes?: boolean;
    captureEpisodes?: 'conversation';
    reasoner?: boolean;
    mind?: boolean;
    semantic?: SemanticConfig;
}
