import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './config.js';
export type { Config } from './config.js';
export { responseContext } from './recall-context.js';
export declare const name = "dsh-mind-mem-plugin";
export declare const inject: string[];
export declare function apply(ctx: Context, config?: Config): void | Promise<void>;
