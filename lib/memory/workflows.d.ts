import { type Connection } from './schema.js';
export declare function eraseWorkflows(db: Connection, scope: string[], at: number, name?: string, key?: string): number;
export declare function workflowCommand(db: Connection, scope: string[], text: string, at: number, keyFor: (name: string) => string, claim: (key: string) => boolean): {
    kind: "success";
    text: string;
} | {
    kind: "error";
    text: string;
};
