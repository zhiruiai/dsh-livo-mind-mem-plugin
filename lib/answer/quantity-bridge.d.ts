export declare function recordedIssue(q: string, lines: string[]): {
    anchor: string;
    equation: string;
} | undefined;
export declare function combinedRate(q: string, lines: string[]): string | undefined;
export declare function rateChain(q: string, quotes: string[], terms: string[]): string | undefined;
export declare function quantityStep(q: string, quotes: string[]): "先从总费用扣除别人承担的金额，只用剩下的费用除以实际分摊人数。" | "核对商品和优惠顺序。几折就乘以十分之几，区分折前抵扣与折后抵扣。" | "先从需求量减去已有空位，再除以同款每件的容量，有余数就向上取整。" | "比另一批多或少的是差额。先求这一批的实际数量，再从原有量中扣除各批用量。" | "只算所问的账单。先算每人份额＝总额÷分摊人数。若问还欠多少，再减去此人已付的部分。" | "只用实际成交价，减去卖方负担的费用。挂牌价不参与计算。" | "统一单位，用可用余量除以每份用量，向下取整。" | "总量除以指定容器的容量，有余数时再加一个。" | "核对满赠条件，实收量与付费量分开算。" | "需求量按人数和每人用量算，再扣可用库存。" | "核对每件的使用时长和价目，超时费只计超出部分，再按件数合计。" | "先核对比例对应的总数。求其余部分时才用互补比例。" | "先确认倍数的基准，区分“是几倍”和“多几倍”。问相差多少再做减法。" | "先算各项金额再结算，区分实付、优惠和找零。只有合计不能推断分项。" | "先核对参与分配的数量和份数，再均分。" | "合并两组时，重复项只算一次。" | "先统一单位，区分总量与单份，再按先后结算增减。";
/** A conditional check on two whole originals, never an inferred memory. */
export declare function quantityBridge(q: string, quotes: string[]): string | undefined;
