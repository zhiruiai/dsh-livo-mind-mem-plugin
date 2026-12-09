import type { UserMessage } from '@deepseek-ai/dsh-llm';
type Control = {
    kind: 'write';
    key: string;
    value: string;
} | {
    kind: 'get';
    key: string;
} | {
    kind: 'forget';
    key?: string;
};
export declare function control(text: string): Control | undefined;
export declare function singleForget(text: string): boolean;
export declare function humanText(message: UserMessage): string;
export {};
