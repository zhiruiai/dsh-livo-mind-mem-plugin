export declare function conditionalRecord(source: string): {
    condition: string;
    subject: string;
    event?: undefined;
} | {
    event: string;
    condition: string;
    subject: string;
} | undefined;
