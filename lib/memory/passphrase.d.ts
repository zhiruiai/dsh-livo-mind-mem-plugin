type Purpose = 'unlock' | 'new' | 'recovery';
/** Return a fresh, caller-owned buffer. Never put a secret in the DSH config. */
export type PasswordReader = (purpose: Purpose, confirm: boolean) => Promise<Buffer>;
export declare function readPrivateLine(label: string): Promise<Buffer<ArrayBuffer>>;
export declare function takePasswordPipe(purpose: Purpose): Buffer<ArrayBuffer> | undefined;
export declare const readPassword: PasswordReader;
export declare function wrapSecret(input: Buffer, password: Buffer, purpose: 'device' | 'recovery'): Promise<Buffer<ArrayBuffer>>;
export declare function unwrapSecret(bytes: Uint8Array, password: Buffer, purpose: 'device' | 'recovery'): Promise<Buffer<ArrayBuffer>>;
export {};
