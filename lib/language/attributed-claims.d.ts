interface SourceRow {
    id: string;
    value: string;
    at?: number;
}
export declare function differentOwner(text: string, rows: SourceRow[]): boolean;
interface Claim<Row> {
    owner: string;
    self: boolean;
    field: string;
    value: string;
    edge: boolean;
    witness?: Row | null;
    detail?: string;
}
interface AttributedMatch<Row> {
    row: Row;
    rank?: number;
    answer?: string | null;
    claims?: Claim<Row>[];
    withdrawn?: boolean;
}
export declare function asksNamedProfileField(text: string): boolean;
export declare function foreignProfileQuestion(text: string, rows: SourceRow[]): boolean;
export declare function declaresRelationship(source: string): boolean;
export declare function attributedEvidence<Row extends SourceRow>(text: string, rows: Row[]): AttributedMatch<Row>[];
export declare function attributedAnswer(text: string, sources?: {
    quote?: string;
    id?: string;
    at?: number;
}[]): string | null;
export {};
