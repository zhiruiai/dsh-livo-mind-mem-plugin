export declare function conditionalRecord(source: string): {
    condition: string;
    subject: string;
    verb: string;
    target: string;
    event?: undefined;
} | {
    event: string;
    condition: string;
    subject: string;
    verb: string;
    target: string;
} | undefined;
