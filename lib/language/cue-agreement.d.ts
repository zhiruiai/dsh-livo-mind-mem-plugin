export type SpokenAgreement = Agreement | ({
    state: 'ignore';
} & Partial<Record<Exclude<keyof Agreement, 'state'>, never>>);
interface Agreement {
    state: 'restricted' | 'withdrawn' | 'external' | 'live' | 'request';
    key: string;
    cue: string;
    action: string;
    form?: 'scene';
    context?: string;
    scope?: string;
    condition?: string;
    literalAllowed?: boolean;
}
export declare function isSceneReport(text: string): boolean;
export declare function sceneLexicalSupport(text: string, scene: Pick<SpokenAgreement, 'cue' | 'scope' | 'context'>): boolean;
export declare function sceneContextForQuery(text: string, scene: Pick<SpokenAgreement, 'cue' | 'context'>): string;
/** null = ordinary text; ignore = quoted material with no attributable authorization. */
export declare function spokenAgreementSource(text: string): SpokenAgreement | null;
export declare function invokesSpokenCue(text: string, cue: string, condition?: string): boolean;
export {};
