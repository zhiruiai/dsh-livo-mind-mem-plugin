export declare function separateRevision(text: string, scene: string): boolean;
export declare function routine(text: string, question?: boolean, purpose?: string): {
    scene: string;
    purpose: string;
    cue: string;
    value: string;
} | {
    scene: string;
    cue: string;
    value: string;
} | undefined;
