#!/usr/bin/env node
import { type Mode } from './keys.js';
import { type PasswordReader } from './passphrase.js';
export declare function storageCommand(args: readonly string[], reader?: PasswordReader): Promise<{
    format: string;
    storeId: string;
    erasuresSha256: string;
} | {
    recipientSha256: string;
} | {
    format: string;
    storeId: string;
    erasuresSha256: string;
    mode?: Mode | undefined;
    integrity: string;
    recipientSha256?: undefined;
}>;
export declare function storageCli(): Promise<void>;
