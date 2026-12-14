export declare function exclusiveMeeting(text: string): {
    condition: string;
    subject: string;
    verb: string;
    target: string;
} | undefined;
type Procedure = {
    event?: string;
    condition: string;
    subject: string;
    verb: string;
    target: string;
};
export declare function conditionalRecord(source: string): Procedure | undefined;
export {};
