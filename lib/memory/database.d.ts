import { DatabaseSync } from 'node:sqlite';
import type { EngineOptions } from './types.js';
export declare const suffix = ".sealed";
export declare function envelopeFor(path: string): string | undefined;
export declare function openPlain(path: string | Buffer | URL, policy?: EngineOptions['encryption']): DatabaseSync;
