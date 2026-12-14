export declare function eventDuty<Row extends {
    value: string;
}>(q: string, rows: Row[]): {
    row: Row;
    answer: string;
}[] | {
    row: Row;
    withdrawn: boolean;
}[] | undefined;
