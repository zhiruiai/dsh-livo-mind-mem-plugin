import type { KeyObject } from 'node:crypto';
export type Ticket = {
    handle: KeyObject;
    storeId: string;
    recoveryRecipient?: string;
};
export declare function prepareKey(envelope: string, password: Buffer): Promise<{
    key: Buffer;
    storeId: string;
    recoveryRecipient?: string;
}>;
