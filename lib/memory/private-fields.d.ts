export declare function forbidden(text: string, folded?: string): boolean;
export declare function contact(key: string, value: string): boolean;
export declare function privatePolicy(fields?: readonly string[]): {
    field: (s: string) => string | undefined;
    sensitive: (text: string) => boolean;
};
