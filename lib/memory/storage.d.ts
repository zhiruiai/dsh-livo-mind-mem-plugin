#!/usr/bin/env node
export declare function storageCommand([action, ...args]: readonly string[]): Promise<{
    format: string;
    storeId: string;
    erasuresSha256: string;
} | {
    format: string;
    storeId: string;
    erasuresSha256: string;
    integrity: string;
}>;
