import type { Mode } from './keys.js';
import { type Connection } from './schema.js';
export declare function protectedMode(mode: unknown): Mode;
export declare function cipherDatabase(path: string, key: Buffer, readonly?: boolean): Connection;
export declare function prepareVault(path: string, background?: boolean): Promise<void>;
export declare function openProtected(path: string, mode: unknown, readonly?: boolean, password?: Buffer): Promise<{
    db: Connection;
    storeId: string;
    recoveryRecipient: string | undefined;
    mode: Mode;
}>;
