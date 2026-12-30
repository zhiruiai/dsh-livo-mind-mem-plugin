export declare function measure<T>(operation: 'open' | 'prepare' | 'primary' | 'write' | 'forget' | 'select', run: () => T): T;
