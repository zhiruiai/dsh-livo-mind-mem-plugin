import { type Connection } from './schema.js';
type Vector = Float32Array;
interface VectorSource {
    id?: string;
    fingerprint: string;
}
export declare const vectorViews: WeakMap<object, (docs: VectorSource[]) => ReturnType<ObservationVectors["read"]>>;
export declare class ObservationVectors {
    #private;
    readonly epoch: string;
    constructor(epoch: string);
    read(db: Connection, role: string, subject: string, docs: VectorSource[]): {
        hits: Map<string, Vector>;
        stage: (fresh: Map<string, Vector>) => void;
    };
    flush(db: Connection, currentEpoch: () => string): void;
}
export {};
