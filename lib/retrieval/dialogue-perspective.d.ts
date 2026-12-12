export declare function intendedSpeaker(query: string): string | undefined;
export declare function matchingParticipant(role: string, speakers: string[]): string | undefined;
export declare function addressedParticipant(target: string, prompt: string, replyLabel: string): boolean;
/** A reference to the words themselves has an explicit speaker or an
 * explicit demonstrative. Do not strip any topic or a third person's name. */
export declare function speechInterpretation(query: string, speakers: string[]): {
    readonly kind: "exchange";
    readonly speaker?: undefined;
} | {
    readonly kind: "last";
    readonly speaker?: undefined;
} | {
    readonly kind: "speaker";
    readonly speaker: string;
} | {
    readonly kind: "unknown";
    readonly speaker?: undefined;
} | undefined;
export declare function statesIntention(body: string): boolean;
export declare function locatesAction(body: string, action: string): boolean;
export declare function dialoguePerspective(query: string, speakers: string[], bodies?: string[]): {
    kind: "search" | "condition" | "relation" | "activity" | "occupation" | "place" | "attitude" | "overview";
    expansion: "双方的称呼和交谈方式，彼此的身份关系" | "我工作的职责、服务对象、专业活动" | "眼前的场所、正在办理的事情、周围的环境" | "我正在做的具体活动，刚刚在忙的事" | "正在寻找、丢失、找不到哪件东西" | "发生的问题，眼下的处境或身体感受" | "说话人的评价、感受和态度" | "交谈的主要内容，交代的具体事实";
    subject: string | undefined;
    action?: undefined;
} | {
    kind: "place";
    expansion: string;
    subject: string | undefined;
    action: string;
} | undefined;
/** A named place or a pair of named people explicitly selected by the user
 * cannot be supplied by a conversation about a different venue or pair. */
export declare function missingDialogueReferent(query: string, speakers: string[], bodies: string[]): boolean;
