type ProcedureMatch<Row> = {
    answer: string;
    evidence: Row[];
    anchors: string[];
} | 'conflict' | undefined;
export declare function procedureException<Row extends {
    value: string;
    at: number;
}>(text: string, rows: Row[]): ProcedureMatch<Row>;
export {};
