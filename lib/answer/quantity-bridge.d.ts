export declare function quantityStep(q: string, quotes: string[]): "核对满赠条件，实收量与付费量分开算。" | "先核对比例对应的总数。求其余部分时才用互补比例。" | "先核对参与分配的数量和份数，再均分。" | "合并两组时，重复项只算一次。" | "先统一单位，区分总量与单份，再按先后结算增减。";
/** A conditional check on two whole originals, never an inferred memory. */
export declare function quantityBridge(q: string, quotes: string[]): string | undefined;
