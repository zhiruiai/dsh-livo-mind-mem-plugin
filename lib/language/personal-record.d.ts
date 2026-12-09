export interface PersonalRecord {
    kind: string;
    title: string;
    body: string;
    start: string;
    from: string;
    end: string;
    until: string;
    startSeconds?: string;
    endSeconds?: string;
}
export declare function personalRecord(text: string): PersonalRecord | null;
export declare function chineseDay(date: string): string;
export declare function recordIndex(rec: PersonalRecord): string;
export declare function timeField(question: string): 'duration' | 'clock' | 'date' | null;
export declare function calendarAnchor(question: string): {
    day: boolean;
    matches: (rec: Pick<PersonalRecord, 'start'>) => boolean;
} | null;
export declare function relatedDayQuestion(text: string): {
    anchor: string;
    target: string;
    offset: number;
    hours: [number, number] | null;
} | null;
export declare function offsetCalendarDay(date: string, offset: number): string;
