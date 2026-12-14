export declare function eventDuty<Row extends {
    value: string;
    at?: number;
}>(q: string, rows: Row[]): {
    row: Row;
    answer: string | undefined;
}[] | {
    row: Row;
    withdrawn: boolean;
}[] | undefined;
