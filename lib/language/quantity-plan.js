import { positiveInteger, numeral as n, exact } from './exact-number.js';
import { batch, filled, groupBalance, orderTotal, sale } from './quantities.js';
const progress = /^(从明天(?:开始|算起|起)[，,]?)?(?:按照?|照)计划[，,]?我?还(?:要|得|需要?)(?:几|多少)(天|次)(?:才?能|就能)?([写读看学做练背抄刷])完(这[本册套份个门][\p{Script=Han}]{1,8})$/u;
const purchase = /^(?:这次|本次|这回)(团购|采购|订购|预购)([\p{Script=Han}]{2,10})[，,]?我(?:一共|总共|合计|共计)(?:需要|该|应该|应|要|得)?(?:付|交|花)多少(?:钱|元|块钱?)$/u;
const minimum = /^(?:装完|装下)?(这[批些][\p{Script=Han}]{1,8}?)[，,]?我?(?:至少|最少)(?:需要?|要|得)?(?:分成?|用|准备)?(?:几|多少)(个[\p{Script=Han}]{0,4}[箱盒袋筐篮组桶]子?|辆[\p{Script=Han}]{0,4}车|[组箱盒袋包桌车批])$/u;
const workload = /^(这[批套本些份][\p{Script=Han}]{1,8})[，,]?我还(?:需要?|要|得)(做|写|读|看|背|抄|刷|加工|打印|完成)(?:几|多少)([页题件张个篇章份行段])$/u;
const rounds = /^把?(这[批些][\p{Script=Han}]{1,9}?)(?:全部?|都)?(处理|加工|打印|扫描|装|搬|运|发|洗|印|烤|蒸|煮)完[，,]?(?:至少|最少)(?:需要?|要|得)?\2?(?:几|多少)(轮|趟|批|次)$/u;
const invalid = /[我他她你们或和与及另不没未改换减补退折赠谁几每各零一二两三四五六七八九十百千万]|优惠|原来|曾经|以前|上次|之前|朋友|同事|室友|估计|大约|打算|可能|计划|免费/u;
const split = (s) => s.split(/[，,；;]/u);
const total = '(?:(?:一共|总共|共计|合计|共)有?|有)';
const capacityStatement = exact('每(?:个|辆)?[\\p{Script=Han}]{0,4}[箱盒袋筐篮桶车]子?最多(?:能|可以)?(?:装下?|放下?|容纳)' +
    n +
    '[人份张个支本件枚袋瓶包盒条册台朵][\\p{Script=Han}]{1,8}');
export function declaresCapacity(line) {
    const limit = capacityStatement.exec(line);
    return !!limit && positiveInteger(limit[1]) > 0;
}
// An upper bound establishes a minimum group count, never an actual inventory.
function containers(q, [a, b]) {
    const [, batch, group] = q;
    const item = batch.slice(2);
    if (invalid.test(item + group) || /的/u.test(item + group))
        return;
    const amount = exact(batch + total + n + '([名人份张个支本件只枚颗粒袋瓶包盒条块册台朵])');
    const count = amount.exec(a) ?? amount.exec(b);
    if (!count || count[2] === group)
        return;
    const each = '每' + group + '最多(?:能|可以)?(?:装下?|放下?|容纳|坐)?' + n + count[2];
    const rule = count.input === a ? b : a;
    const limit = exact(each + item).exec(rule) ?? exact(batch + each).exec(rule);
    if (limit)
        return groups(group, count[1], limit[1], [item]);
}
// A stated single machine must be the one used for the entire job.
function cycles(q, [a, b]) {
    const [, batch, action, group] = q;
    const setup = /^(?:这次|这回|本次)?([\p{Script=Han}]{0,5})只有一([只台个辆艘])([\p{Script=Han}]{1,6})[，,]/u.exec(a);
    const each = '[每一]' + group + '最多(?:能|可以)?' + action + ' *' + n + ' *';
    const rate = exact(each + '([张件个包箱串捆份本袋条盘])([\\p{Script=Han}]{1,8})').exec(a.slice(setup?.[0].length));
    if (!rate)
        return;
    const [, limit, unit, item] = rate;
    const intro = /^[\p{Script=Han}]{1,4}前(?:清点|盘点)[\p{Script=Han}]{1,6}[，,]/u.exec(b);
    const context = [item.replace(/^零(?=.)/u, ''), setup?.[1], setup?.[3], intro?.[0]].join('');
    if (invalid.test(context) || /的|别人|更正|延期|原先|过去|之前|昨天|明天/u.test(context))
        return;
    const prepared = '(?:大家)?(' + unit + '|装|整理|准备|打包)好的';
    const device = setup ? '用[这那]' + setup[2] + setup[3] : '';
    const end = '[，,](?:全|都)要' + device + action + '完';
    const amount = '(?:这[批些]|' + prepared + ')' + item + total + ' *' + n + ' *' + unit;
    const count = exact(amount + (setup ? end : '(?:' + end + ')?')).exec(b.slice(intro?.[0].length));
    if (!count || (batch.slice(2) !== item && !(count[1] === unit && batch.slice(2) === item + unit)))
        return;
    return groups(group, count[2], limit, setup ? [item, setup[3]] : [item]);
}
function groups(group, count, limit, anchors) {
    const size = positiveInteger(count), capacity = positiveInteger(limit);
    if (!size || !capacity)
        return;
    const answer = Math.ceil(size / capacity);
    return {
        answer: answer + group,
        calculation: '⌈' + size + ' ÷ ' + capacity + '⌉ = ' + answer,
        anchors,
    };
}
function unfinished(q, [a, b]) {
    const [, batch, verb, unit] = q;
    if (invalid.test(batch) || batch.includes('的'))
        return;
    const layout = exact(batch + total + n + '([组套批份册包])[，,]每\\2有?' + n + unit).exec(a);
    if (!layout || layout[2] === unit)
        return;
    const action = verb === '完成' ? verb : verb + '完';
    const cumulative = batch + '我(?:已经)?累计' + action + '了';
    const prefix = '我已经' + action + '了?' + batch + '的前';
    const done = exact('(?:' + cumulative + '|' + prefix + ')' + n + unit).exec(b);
    if (!done)
        return;
    const result = groupBalance(layout[1], layout[3], done[1], unit);
    if (result)
        return { ...result, anchors: [batch.slice(2)] };
}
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
    const done = exact(`(?:${prefix}|${cumulative})${n}(.)`).exec(record);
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
    const result = orderTotal(prices, items, invalid);
    if (result)
        return { ...result, anchors: [product, event] };
}
// Inventory and consumption have to agree in both units. Keep tenths
// integral throughout, and never silently round to a partial day or week.
const supply = /^(?:我的|我这批|这批|这些|我剩下的)([\p{Script=Han}]{2,10}?)(?:还能用|够用|能用|可以用)(?:几|多少)(天|周|个月)$/u;
const measured = n +
    '(?:[.点]([零一二三四五六七八九\\d]))?(公斤|千克|毫升|[张支块瓶包袋个盒斤升克米])([\\p{Script=Han}]{2,10})';
const stock = exact('我(?:现在|目前|一共)?(?:还剩下?|备了|存有|有)' + measured);
export const needsFreshCount = (question, source) => supply.test(question.trim().replace(/[？?]$/u, '')) &&
    stock.test(source.trim().replace(/[。.]$/u, ''));
const consumption = exact('我每(?:天|周|个月|月)(?:固定|都)?(?:用掉?|消耗|需要)' + measured);
function coverage(q, [a, b]) {
    const [, item, period] = q;
    if (invalid.test(item))
        return;
    const have = stock.exec(a) ?? stock.exec(b);
    if (!have || have[4] !== item)
        return;
    const need = consumption.exec(have.input === a ? b : a);
    if (!need || need[4] !== item || need[3] !== have[3])
        return;
    if (!need.input.startsWith('我每' + period) &&
        !(period === '个月' && need.input.startsWith('我每月')))
        return;
    const tenths = ([, whole, digit]) => {
        const units = positiveInteger(whole);
        if (!units && whole !== '0' && whole !== '零')
            return 0;
        return units * 10 + (positiveInteger(digit ?? '') || 0);
    };
    const total = tenths(have), per = tenths(need);
    if (!total || !per || total % per)
        return;
    const answer = total / per + period;
    return { answer, calculation: total / 10 + ' ÷ ' + per / 10 + ' = ' + answer, anchors: [item] };
}
// Keep all three labels on both observations. Reject additional transfers,
// including later ones that omit the location and product.
const balance = /^([\p{Script=Han}]{2,9}?)(?:里|中)?(?:现在)?还剩下?(?:几|多少)([个卷件本支盒包瓶箱枚张台袋套])([\p{Script=Han}]{2,8})$/u;
function withdrawal([, place, unit, item], [a, b]) {
    if (invalid.test(place + item))
        return;
    const amount = n + unit + item;
    const opening = exact(place + '(?:里|中)?(?:原来|原先|起初)?(?:有|存着|存有|放着)' + amount).exec(a);
    const issue = exact('我从' + place + '(?:里|中)?(?:取走|拿走|取出|拿出|领走)了?' + amount).exec(b);
    if (!opening || !issue)
        return;
    const left = positiveInteger(opening[1]), right = positiveInteger(issue[1]);
    if (!right || left < right)
        return;
    return {
        answer: String(left - right) + unit,
        calculation: left + ' − ' + right + ' = ' + (left - right),
        anchors: [place, item],
    };
}
const plans = [
    [supply, coverage],
    [progress, remaining],
    [purchase, basket],
    [minimum, containers],
    [rounds, cycles],
    [workload, unfinished],
    batch,
    filled,
    sale,
];
export const asksQuantityPlan = (q) => plans.some(([pattern]) => pattern.test(q));
export function quantityPlan(q, lines) {
    for (const [pattern, solve] of plans) {
        const match = pattern.exec(q);
        if (match)
            return solve(match, lines);
    }
    // A lone statement can also quote the current balance directly.
    const location = balance.exec(q);
    if (location)
        return withdrawal(location, lines);
}
