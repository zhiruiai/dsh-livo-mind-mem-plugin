import type { EngineOptions } from '../memory/types.js';
import type { EvidenceSelector, SemanticConfig } from '../retrieval/config.js';
export interface Config extends EngineOptions {
    dbPath?: string;
    /** Optional second, separately provisioned vault. The primary must be local or pq. */
    vaultPath?: string;
    /** Additional private field labels, matched literally and locally. */
    privateFields?: string[];
    userId?: string;
    roleId?: string;
    /** Only register /mindmem. No automatic capture or model-facing hooks. */
    commandsOnly?: boolean;
    /** Hide command details in Web/RPC replies and session events. Always on for vaults. */
    privateCommands?: boolean;
    /** Vault connections lock after 1–86400 idle seconds (default 300). */
    idleLockSeconds?: number;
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
