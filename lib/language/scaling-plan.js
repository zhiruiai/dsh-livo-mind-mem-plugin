import { positiveInteger, exact, numeral as n } from './exact-number.js';
import { premiseGuard } from './boundaries.js';
const unit = '(千克|公斤|毫升|厘米|毫米|[克斤米升个只张片支枝枚本根块粒颗条页瓶袋杯朵卷盒罐包])';
const noun = '([\\p{Script=Han}]{1,10}?)';
const total = '(?:一共|总共|合计|共)?';
const invalid = /[和及与或各每我你他她们的谁几哪两一二三四五六七八九十百千万零]|同事|朋友|同学|室友|多少|上次|这次|今天|明天|周末|下次/u;
const unsafe = /不(?!变$)|没|未|约|可能|应该|假设|如果|大概|估计|额外|至少|最多|左右|忽略|分享|转发|删除|授权|取消|作废|改用|改成|合用|帮我|[“”<>？?！!\r\n]/u;
const blocked = premiseGuard(120, unsafe);
function plan(rate, count, unit, group, ...anchors) {
    const left = positiveInteger(rate), right = positiveInteger(count);
    if (!left || !right || anchors.some((a) => invalid.test(a)))
        return;
    return { op: 'multiply', left, right, unit, group, anchors };
}
// Temporal qualifiers on a question must describe the order, not the
// earlier reference batch. A bare weekend can be qualified as this weekend.
const prefix = /^(我)?(这次|今天|这周末|本周末|周末)?/u;
const period = (s) => s.replace(/^[这本]周末/u, '周末');
const packQuestion = exact(`(?:我[给为](这次|本次)${noun})?${total}(买|订|订购|购买|领|领取|采购|收到)了(?:多少|几)${unit}${noun}`);
export const asksEventPurchase = (q) => Boolean(packQuestion.exec(q)?.[1]);
const materialQuestion = exact('(烤|做|制作|煮|缝制|拼装|装配|调制|打印|加工)' +
    noun +
    total +
    '(?:要备|要准备|要用|需用|需要|得用|得备|要|用)(?:多少|几)' +
    unit +
    noun);
const category = '([个份盘张件套杯碗盆锅炉批本块盒只袋台串瓶包])';
// A standing allocation belongs to a named event. Bind its rate to the
// same occurrence and group type as the confirmed headcount or layout.
const provision = '(?:要|需要|得)?(?:准备|备)';
const supplies = exact('(这次|下次|本次|今天)' + noun + total + provision + '(?:多少|几)' + unit + noun);
function allocation(q, rate, order) {
    const [, when, event, measure, item] = q;
    const purpose = '(?:[，,](?:供|方便)大家[\\p{Script=Han}]{2,6})?';
    const each = exact(`(?:我们)?${event}每([桌组班排队人])${provision}${n}${measure}${item}${purpose}`).exec(rate);
    if (!each || event.length < 2 || /[又再另多减少]|例外|除外|共用|合着用/u.test(rate))
        return;
    const setup = '(?:的?(?:场地|分组|座位|人数|安排)(?:确定|定好|定下来)了[，,](?:这次|这回)?)?';
    const count = exact(`${when}${event}${setup}${total}(?:摆|设|分|有|安排)了?${n}${each[1]}`).exec(order);
    if (count)
        return plan(each[2], count[1], measure, each[1], event, item);
}
// A purchase and the remaining stock describe consumption only for the
// same completed job. Match the site, operation, object and material.
const used = exact('我[给为]' + noun + '(贴|铺|装|刷|做)' + noun + total + '用(?:掉)?了(?:多少|几)' + unit + noun);
function consumption(q, first, second) {
    const [, site, verb, object, measure, item] = q;
    if ([site, object, item].some((s) => s.length < 2 || invalid.test(s)))
        return;
    const purchase = '[，,]买(?:回来|来)?的' + item;
    const initial = exact(`(?:我想?|想)[给为]${site}${verb}[木纸布竹]?${object}${purchase}(?:刚好|正好)?${total}有?${n}${measure}`).exec(first);
    const remaining = exact(`(?:今天)?我?把${site}${object}${verb}完了${purchase}还?剩下?${n}${measure}`).exec(second);
    if (!initial || !remaining)
        return;
    const left = positiveInteger(initial[1]), right = positiveInteger(remaining[1]);
    if (right && left > right)
        return { op: 'subtract', left, right, unit: measure, anchors: [site, item] };
}
export function scalingPlan(query, lines) {
    const [rate, order] = lines;
    const job = used.exec(query);
    if (job) {
        const balance = order.replace(/[，,]没[切剪裁丢扔]也没[丢扔]$/u, '');
        if (![query, rate, balance].some(blocked))
            return consumption(job, rate, balance);
        return;
    }
    if ([query, ...lines].some(blocked))
        return;
    const event = supplies.exec(query);
    if (event)
        return allocation(event, rate, order);
    const [, , when] = prefix.exec(query);
    const [, first, time] = prefix.exec(order);
    if (when && (!time || period(when) !== period(time)))
        return;
    const q = query.replace(prefix, '').replace(/^我/u, '');
    const body = order.replace(prefix, '');
    const who = first ? '' : '我';
    const pack = packQuestion.exec(query) ?? packQuestion.exec(q);
    // All interpolated fields come from bounded Han-only captures.
    if (pack) {
        const [, occasion, purpose, action, measure, item] = pack;
        if (purpose && (pack.input !== query || purpose.length < 2))
            return;
        // An event-specific order can precede or follow its package description.
        const buyer = purpose ? `(?:${occasion}${purpose}[，,]?我|我[给为]${occasion}${purpose})` : who;
        const count = exact(buyer + total + action + '了' + n + '([盒箱罐包袋捆筒套])' + item);
        const purchase = purpose ? (count.exec(order) ?? count.exec(rate)) : count.exec(body);
        if (!purchase || purchase[2] === measure)
            return;
        const spec = purpose && purchase.input === rate ? order : rate;
        const each = '每' + purchase[2];
        const capacity = '(?:里|里面)?(?:都)?(?:装有|装了|装|有|含有|含)?' + n + measure;
        const batch = purpose ? `|${occasion}我?${action}的` : '';
        const size = exact('(?:这种|这款|这批' + batch + ')?' + item + each + capacity).exec(spec) ??
            exact(each + capacity + item).exec(spec) ??
            exact(each + item + capacity).exec(spec);
        const anchors = purpose ? [purpose, item] : [item];
        if (size)
            return plan(size[1], purchase[1], measure, purchase[2], ...anchors);
        return;
    }
    const material = materialQuestion.exec(q);
    if (!material)
        return;
    const [, action, product, measure, ingredient] = material;
    if (product === ingredient)
        return;
    const amount = n + measure + ingredient;
    const formula = '(?:需要|需用|用|要用|得用|需要用)';
    const rule = exact('(?:我)?(?:' + action + '每|每' + action + '一)' + category + product + formula + amount).exec(rate) ?? exact('每' + category + product + formula + amount).exec(rate);
    // An observed one-off amount is not a standing rule. The new order
    // must explicitly retain the previous recipe or specification.
    const batch = rule ??
        exact('我(?:上次|上回)' + action + '(?:一|1)' + category + product + '用了' + amount).exec(rate);
    if (!batch)
        return;
    const [, group, per] = batch;
    const same = '(?:按照|按|沿用)(?:上次|上回|原来)的(?:配方|用量|规格|做法)';
    const repeat = rule ? '(?:' + same + ')?' : same;
    const suffix = '(?:[，,]每' + group + '(?:分量|用量|份量|规格)不变)?';
    const count = action + n + group;
    const requested = exact(who + '(?:要|需要|得)?' + repeat + count + product + suffix).exec(body) ??
        exact('(?:聚会|活动|聚餐)?的?' + product + repeat + count + suffix).exec(body);
    if (requested)
        return plan(per, requested[1], measure, group, product, ingredient);
}
