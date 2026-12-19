import { positiveInteger } from './exact-number.js';
// Only the named category's cumulative spending can reduce a periodic cap.
// Individual transactions, different periods and other payers are not totals.
const money = '([一二三四五六七八九十百千两零\\d]{1,7})(?:元|块钱?)';
const exact = (body) => new RegExp('^' + body + '$', 'u');
const periods = [
    ['(?:这周|本周|这个星期|本星期)', '每周'],
    ['(?:这个月|本月|这月)', '每个?月'],
    ['今天', '每天'],
];
const invalid = /[我你他她它们的每前后谁该或与和及共另又再几零一二两三四五六七八九十百千万]|以前|昨|明天|同事|朋友|室友|家人|上周|下周|上月|下月|预算|合计|最多|至少|大概|暂时|可能|假如|不要|花掉|花了|不到|超过/u;
const request = exact('(?:按(?:照)?我的?预算[，,])?(?:我)?(' +
    periods.map(([now]) => now).join('|') +
    ')(?:我的?)?([\\p{Script=Han}]{2,10}?)(?:的?预算)?(?:最多)?(?:还能花|还可以花|还剩下?|余额是?)(?:多少(?:钱|元|块钱?)|几元)');
// Require the same outing and fee on both receipts. A booking length is
// not the group size, and an uneven split needs a rounding agreement.
const shareRequest = /^(?:这次|这回|本次)([\p{Script=Han}]{2,8}?)的([\p{Script=Han}]{1,7}费)[，,]?(?:我|每人|每个人)(?:应该|该|要|得)?(?:分摊|出|付|承担|摊)(?:多少(?:钱|元|块钱?)|几元)$/u;
export const asksShare = (q) => shareRequest.test(q);
function share(question, lines) {
    const m = shareRequest.exec(question);
    if (!m || invalid.test(m[1] + m[2]))
        return;
    const [, event, fee] = m;
    const topic = '(?:这次|这回|本次)' + event;
    const cost = exact(topic +
        '(?:订了[一二两三四五六七八九十\\d]{1,2}[晚天间辆])?[，,]?的?' +
        fee +
        '(?:总共|一共|合计|总计|共)(?:是|为|花了)?' +
        money);
    const agreement = exact('(?:我(?:和|跟|与)[\\p{Script=Han}]{2,4}(?:说好|商量好|约好)了[，,])?' +
        topic +
        '的?' +
        fee +
        '[，,]?由?我(?:们)?(俩|[一二两三四五六七八九十\\d]{1,3}个?人)(?:一起)?(?:平摊|均摊|均分)(?:[，,][\\p{Script=Han}]{1,4}各自带)?');
    const [a, b] = lines;
    const receipt = cost.exec(a) ?? cost.exec(b);
    if (!receipt)
        return;
    const split = agreement.exec(receipt.input === a ? b : a);
    if (!split || /(?:没有|别|不|没|未|他和|她和|无须|不用)/u.test(split.input))
        return;
    const left = positiveInteger(receipt[1]);
    const right = split[1] === '俩' ? 2 : positiveInteger(split[1].replace(/个?人$/u, ''));
    if (!left || right < 2 || left % right)
        return;
    return { op: 'divide', left, right, unit: '元', anchors: [event, fee] };
}
export function budgetPlan(question, [cap, total]) {
    const q = request.exec(question);
    if (!q)
        return share(question, [cap, total]);
    if (invalid.test(q[2]))
        return;
    const [, when, category] = q;
    const [period, frequency] = periods.find(([p]) => exact(p).test(when));
    const term = category + '(?:的钱|钱)?';
    const max = exact('(?:我(?:打算)?把' +
        term +
        '(?:控制|限制)在' +
        frequency +
        money +
        '(?:之内|以内)|' +
        '(?:我的?)?(?:' +
        frequency +
        '|' +
        period +
        ')' +
        category +
        '的?预算(?:是|为|定为|有)' +
        money +
        '|' +
        '(?:我的?)?' +
        category +
        '的?预算(?:是|为)?(?:' +
        frequency +
        '|' +
        period +
        ')' +
        money +
        ')').exec(cap);
    const used = exact('(?:我)?' +
        period +
        '(?:我)?' +
        term +
        '(?:已经|已)?(?:一共|总共|合计|累计|总计|共|到现在一共)(?:花了|花掉了?|用掉了?|用了|支出了?)' +
        money +
        '了?').exec(total) ??
        exact('(?:我)?' + period + '(?:我)?' + term + '(?:已|已经)(?:用掉了?|用了|花掉了?)' + money + '了?').exec(total);
    if (!max || !used)
        return;
    const left = positiveInteger(max.slice(1).find(Boolean) ?? ''), right = positiveInteger(used[1]);
    if (!left || !right || left < right)
        return;
    return { op: 'subtract', left, right, unit: '元', anchors: [category] };
}
