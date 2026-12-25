#!/usr/bin/env node
export declare function storageCommand([action, ...args]: readonly string[]): Promise<{
    format: string;
    storeId: string;
    erasuresSha256: string;
} | {
    recipientSha256: string;
} | {
    format: string;
    storeId: string;
    erasuresSha256: string;
    mode?: "pq" | "local" | undefined;
    integrity: string;
    recipientSha256?: undefined;
}>;
export declare function storageCli(): Promise<void>;
