import { positiveInteger } from './exact-number.js';
const progress = /^(从明天(?:开始|算起|起)[，,]?)?(?:按照?|照)计划[，,]?我?还(?:要|得|需要?)(?:几|多少)(天|次)(?:才?能|就能)?([写读看学做练背抄刷])完(这[本册套份个门][\p{Script=Han}]{1,8})$/u;
const purchase = /^(?:这次|本次|这回)(团购|采购|订购|预购)([\p{Script=Han}]{2,10})[，,]?我(?:一共|总共|合计|共计)(?:需要|该|应该|应|要|得)?(?:付|交|花)多少(?:钱|元|块钱?)$/u;
export const asksQuantityPlan = (q) => progress.test(q) || purchase.test(q);
const invalid = /[我他她你们或和与及另不没未改换减补退折赠谁几每各零一二两三四五六七八九十百千万]|优惠|原来|曾经|以前|上次|之前|朋友|同事|室友|估计|大约|打算|可能|计划|免费/u;
const split = (s) => s.split(/[，,；;]/u);
// Compute whole work periods from a cumulative prefix, never a day's increment.
function remaining(q, [schedule, report]) {
    const [, tomorrow, period, verb, item] = q;
    if (invalid.test(item) ||
        (tomorrow && period !== '天') ||
        (period === '天' && !/^(?:我|截至|到)?今天/u.test(report)))
        return;
    const title = /^我(?:给自己)?(?:定|制定)了([\p{Script=Han}]{2,6})计划[，,]/u.exec(schedule);
    const plan = schedule.slice(title?.[0].length).replace(/^我/u, '');
    if (!plan.startsWith(item) || (title && invalid.test(title[1])))
        return;
    const parts = split(plan.slice(item.length));
    if (parts.length !== 2)
        return;
    const each = /^我?(?:从第一(.)开始)?每([天次])(.)([零一二两三四五六七八九十百千\d]{1,7})([页章题节篇段课行])$/u;
    const rate = each.exec(parts[0]) ?? each.exec(parts[1]);
    if (!rate || rate[2] !== period || rate[3] !== verb)
        return;
    const total = /^(?:整(.))?(?:一共|总共|共|共计)([零一二两三四五六七八九十百千\d]{1,7})(.)$/u.exec(parts[0] === rate.input ? parts[1] : parts[0]);
    if (!total || (total[1] && total[1] !== item[1]))
        return;
    const task = /^今天的([\p{Script=Han}]{2,6})任务完成了[，,]/u.exec(report);
    if (task && task[1] !== title?.[1])
        return;
    const record = task
        ? '我' + report.slice(task[0].length)
        : report.replace(/^(?:截至|到)今天[，,]?/u, '').replace(/^我今天/u, '我');
    // Interpolated terms are bounded Han words obtained from the question.
    const prefix = '我(?:从头到现在|到现在)?(?:正好|已经|一共|累计)?' + verb + '完' + item + '的前';
    const cumulative = item + '我累计' + verb + '了';
    const done = new RegExp('^(?:' + prefix + '|' + cumulative + ')([零一二两三四五六七八九十百千0-9]{1,7})(.)$', 'u').exec(record);
    if (!done || [rate[1], total[3], done[2]].some((unit) => unit && unit !== rate[5]))
        return;
    const size = positiveInteger(total[2]), pace = positiveInteger(rate[4]), finished = positiveInteger(done[1]);
    if (!pace || !finished || finished > size)
        return;
    const left = size - finished;
    const count = Math.ceil(left / pace);
    const formula = '(' + size + ' − ' + finished + ') ÷ ' + pace;
    return {
        answer: count + period,
        calculation: (left % pace ? '⌈' + formula + '⌉' : formula) + ' = ' + count,
        anchors: [item.length > 3 ? item.slice(2) : item],
    };
}
// A scoped basket and its price list can arrive in either order. Match by
// exact variant and measure, never position or a shared product suffix.
function basket(q, lines) {
    const [, event, product] = q;
    if (invalid.test(product))
        return;
    const order = /^(?:[\p{Script=Han}]{1,6}(?:社|团|班|组|队|公司|协会))?(?:这次|本次|这回)([\p{Script=Han}]{4,12})[，,]我(?:自己)?(?:买|要|订|预订|订购)了(.+)$/u;
    const mine = order.exec(lines[0]) ?? order.exec(lines[1]);
    if (!mine || mine[1] !== event + product || invalid.test(mine.input.split(/[，,]/u)[0]))
        return;
    const [header, ...prices] = split(lines[0] === mine.input ? lines[1] : lines[0]);
    const scope = header.replace(/的?(?:价钱|价格|单价)(?:出来了|定了|如下)?$/u, '');
    if (scope !== event + product && scope !== product + event)
        return;
    if (/^(?:不另收运费|免运费|包邮)$/u.test(prices.at(-1)))
        prices.pop();
    const items = mine[2].split(/[、和及]/u);
    if (prices.length !== 2 || items.length !== 2)
        return;
    const rates = new Map();
    for (const line of prices) {
        const p = /^([\p{Script=Han}]{1,10})每(公斤|千克|[副张包盒瓶本支件套份个双袋箱斤台块册把])([零一二两三四五六七八九十百千\d]{1,7})(?:元|块钱?)$/u.exec(line);
        if (!p || invalid.test(p[1]) || rates.has(p[1]))
            return;
        rates.set(p[1], { price: positiveInteger(p[3]), unit: p[2] });
    }
    const terms = [];
    let sum = 0;
    for (const line of items) {
        const part = /^([零一二两三四五六七八九十百千\d]{1,7})(公斤|千克|.)([\p{Script=Han}]{1,10})$/u.exec(line);
        if (!part)
            return;
        const count = positiveInteger(part[1]), rate = rates.get(part[3]);
        if (!count || !rate?.price || rate.unit !== part[2])
            return;
        rates.delete(part[3]);
        terms.push(count + '×' + rate.price);
        sum += count * rate.price;
    }
    return {
        answer: sum + '元',
        calculation: terms.join(' + ') + ' = ' + sum,
        anchors: [product, event],
    };
}
export function quantityPlan(q, lines) {
    const request = progress.exec(q);
    if (request)
        return remaining(request, lines);
    const buy = purchase.exec(q);
    if (buy)
        return basket(buy, lines);
}
