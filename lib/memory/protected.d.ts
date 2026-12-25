import { type Connection } from './schema.js';
export declare function protectedMode(mode: unknown): 'local' | 'pq';
export declare function cipherDatabase(path: string, key: Buffer, readonly?: boolean): Connection;
export declare function openProtected(path: string, mode: unknown, readonly?: boolean): Promise<{
    db: Connection;
    storeId: string;
    recoveryRecipient: string | undefined;
    mode: "pq" | "local";
}>;
