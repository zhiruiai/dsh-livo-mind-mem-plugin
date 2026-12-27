// 赶上周日 is a verb followed by Sunday. In 每周一次 and 隔周一次 the
// number belongs to a frequency, not to a weekday.
export const eventDay = /(?:(?<!赶)上上?|下下?|本)?周(?!(?<=[每隔]周)一次)[一二三四五六日天末]|[昨今明前后][天早晚]|\d{1,2}月\d{1,2}[日号]/gu;
export function normalizeWeekdays(text) {
    return text
        .normalize('NFKC')
        .replace(/星期|礼拜/gu, '周')
        .replace(/这周/gu, '本周')
        .replace(/周天/gu, '周日');
}
