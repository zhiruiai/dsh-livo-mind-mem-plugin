export declare function dialogueFocus(query: string, speakers: string[], bodies: string[], recent: boolean): {
    named: string[];
    referenced: boolean;
    hasTopic: boolean;
    inferred: boolean;
    hits: (body: string) => number;
    missingEntity: boolean;
};
