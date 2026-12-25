type Mode = 'local' | 'pq';
type Purpose = 'live' | 'backup' | 'checkpoint';
export declare function recoveryRecipient(identity: string): Promise<string>;
export declare function createRecovery(): Promise<{
    identity: string;
    recipient: string;
}>;
export declare function createKeys(mode: Mode, storeId: string, recipient?: string, purpose?: Purpose, digest?: string): Promise<{
    key: Buffer<ArrayBuffer>;
    envelope: string;
}>;
export declare function unlockKeys(envelope: string, mode: Mode, purpose?: Purpose, recoveryIdentity?: string): Promise<{
    key: Buffer<ArrayBuffer>;
    storeId: string;
    recoveryRecipient: string | undefined;
}>;
export {};
