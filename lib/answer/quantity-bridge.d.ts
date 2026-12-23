export declare function quantityStep(q: string, quotes: string[]): "核对满赠条件，实收量与付费量分开算。" | "需求量按人数和每人用量算，再扣可用库存。" | "核对每件的使用时长和价目，超时费只计超出部分，再按件数合计。" | "先核对比例对应的总数。求其余部分时才用互补比例。" | "先确认倍数的基准，区分“是几倍”和“多几倍”。问相差多少再做减法。" | "先算各项金额再结算，区分实付、优惠和找零。只有合计不能推断分项。" | "先核对参与分配的数量和份数，再均分。" | "合并两组时，重复项只算一次。" | "先统一单位，区分总量与单份，再按先后结算增减。";
/** A conditional check on two whole originals, never an inferred memory. */
export declare function quantityBridge(q: string, quotes: string[]): string | undefined;
