export declare const hostRoleLine: RegExp;
export declare function speakerLine(text: string): {
    speaker: string;
    body: string;
    asks: boolean;
} | undefined;
