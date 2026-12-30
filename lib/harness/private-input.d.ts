import { type privatePolicy } from '../memory/private-fields.js';
export declare function privateOperation(text: string, policy: ReturnType<typeof privatePolicy>): {
    kind: "get";
    key: string;
} | {
    kind: "forget";
    key?: string;
} | {
    kind: "write";
    key: string;
    value: string;
} | null | undefined;
