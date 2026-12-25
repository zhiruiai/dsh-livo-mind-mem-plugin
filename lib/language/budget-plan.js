import { exact, positiveInteger, numeral } from './exact-number.js';
// Only the named category's cumulative spending can reduce a periodic cap.
// Individual transactions, different periods and other payers are not totals.
const money = numeral + '(?:元|块钱?)';
const periods = [
    ['(?:这周|本周|这个星期|本星期)', '每周'],
    ['(?:这个月|本月|这月)', '每个?月'],
    ['今天', '每天'],
];
const invalid = /[我你他她它们的每前后谁该或与和及共另又再几零一二两三四五六七八九十百千万]|以前|昨|明天|同事|朋友|室友|家人|上周|下周|上月|下月|预算|合计|最多|至少|大概|暂时|可能|假如|不要|花掉|花了|不到|超过/u;
const request = exact('(?:按(?:照)?我的?预算[，,])?(?:我)?(' +
    periods.map(([now]) => now).join('|') +
    ')(?:我的?)?([\\p{Script=Han}]{2,10}?)(?:的?预算)?(?:最多)?(?:还能花|还可以花|还剩下?|余额是?)(?:多少(?:钱|元|块钱?)|几元)');
export function budgetCategory(question) {
    const category = request.exec(question)?.[2];
    return category && !invalid.test(category) ? category : undefined;
}
// Require the same outing and fee on both receipts. A booking length is
// not the group size, and an uneven split needs a rounding agreement.
const shareRequest = /^(?:这次|这回|本次|去)([\p{Script=Han}]{2,8}?)的([\p{Script=Han}]{1,7}费)[，,]?(?:我|每人|每个人)(?:应该|该|要|得)?(?:分摊|出|付|承担|摊)(?:多少(?:钱|元|块钱?)|几元)$/u;
const byFee = /^(我|每个?人)(?:应该|该|要|得)?(?:分摊|均摊|平摊|摊|出)多少(?:元|钱)?([\p{Script=Han}]{1,7}费)$/u;
const feeFirst = /^((?:[\p{Script=Han}]{2,8}的)?[\p{Script=Han}]{1,7}费)[，,]?(我|每个?人)(?:应该|该|要|得)?(?:分摊|均摊|平摊|摊|出)多少(?:钱|元|块钱?)?$/u;
const refundRequest = /^(?:算上|扣除|减去)退款[，,](这次|本次|这回)([\p{Script=Han}]{2,10})每([人户家组])实际(?:出|付|承担)了多少(?:钱|元|块钱?)$/u;
export const asksShare = (q) => [shareRequest, byFee, feeFirst, refundRequest].some((pattern) => pattern.test(q));
// A sum names both charges and the outing. Neither a bare price nor an
// unassigned group expense establishes that the speaker actually paid it.
const sumRequest = /^([\p{Script=Han}]{2,8}?)(?:加上|和)([\p{Script=Han}]{2,8})[，,]我(?:这次|这回|本次)([\p{Script=Han}]{2,8}?)(?:一共|总共|合计)(垫|付|花)了多少(?:钱|元|块钱?)$/u;
const projectRequest = /^这[张本份项场次套件个部]([\p{Script=Han}]{2,10})[，,]?我(?:一共|总共|合计)垫(?:付)?了多少(?:钱|元|块钱?)$/u;
const shoppingRequest = /^(?:周|星期|礼拜)([一二三四五六日天])的([\p{Script=Han}]{2,8}?)(?:加上|和)([\p{Script=Han}]{2,8}?)(?:一共|总共|合计|共)花了多少(?:钱|元|块钱?)$/u;
const discountRequest = /^我(办|买|办理|购买)这([张本件套个部双台])([\p{Script=Han}]{2,10}?)打?折后(?:要付|应付|实付|得付|付)多少(?:钱|元|块钱?)$/u;
const advanceRequest = /^(这[节次场项门笔])([\p{Script=Han}]{2,10})[，,]?我(实际垫付?了|需要垫付?)多少(?:钱|元|块钱?)$/u;
export const asksCostSum = (q) => [sumRequest, projectRequest, shoppingRequest, discountRequest, advanceRequest].some((pattern) => pattern.test(q));
const invalidCharge = (s) => invalid.test(s) || /[不没未退含扣减总]|上次|估计|计划|折扣|打算/u.test(s);
function sum(left, right, ...anchors) {
    if (!left || !right)
        return;
    return {
        answer: left + right + '元',
        anchors,
        calculation: left + ' + ' + right + ' = ' + (left + right),
    };
}
// A short project name can identify a purchase plus a separate service fee.
// Both receipts must name exactly the same project and explicitly bind the payer.
const label = '([\\p{Script=Han}]{2,12})';
const purchase = exact('(?:制作|做|筹备|准备)' +
    label +
    '花了' +
    money +
    '买了?' +
    label +
    '[，,]先?(?:拿|用)我(?:自己)?的钱垫的');
const fee = exact(label + '的' + label + '费' + money + '也是我(?:出|垫|付)的');
function projectSum(question, a, b) {
    const subject = projectRequest.exec(question)?.[1];
    if (!subject)
        return;
    const item = purchase.exec(a), service = fee.exec(b);
    if (!item || !service || item[1] !== service[1] || !item[1].endsWith(subject))
        return;
    if ([item[1], item[3], service[2]].some(invalidCharge) ||
        // Purchase summaries can describe the first receipt under a broader name.
        /买|购|材料|物料|原料/u.test(service[2]) ||
        item[3].includes(service[2]) ||
        service[2].includes(item[3]))
        return;
    return sum(positiveInteger(item[2]), positiveInteger(service[3]), subject);
}
function discountedCost(question, a, b) {
    const m = discountRequest.exec(question);
    if (!m || invalidCharge(m[3]))
        return;
    const [, verb, unit, item] = m;
    // The question may shorten a product name. Both records must agree on
    // the full label, including any qualifier, before applying a rate.
    const price = exact(String.raw `我(?:看中|相中|选中)的[那这]${unit}([\p{Script=Han}]{0,6}${item})原价(?:是|为)?${money}`);
    const list = price.exec(a) ?? price.exec(b);
    if (!list || invalidCharge(list[1]) || /非|限|除|仅|其余|别家|另一/u.test(list[1]))
        return;
    const offer = exact(`(?:店家|商家|店员|老板)说我${verb}${list[1]}可以按原价打([一二三四五六七八九1-9])折`);
    const yuan = positiveInteger(list[2]);
    const rate = positiveInteger(offer.exec(list.input === a ? b : a)?.[1] ?? '');
    if (!yuan || !rate || (yuan * rate) % 10)
        return;
    const paid = (yuan * rate) / 10;
    const calculation = `${yuan} × ${rate} ÷ 10 = ${paid}`;
    return { answer: paid + '元', anchors: [item], calculation };
}
function shoppingSum(question, a, b) {
    const m = shoppingRequest.exec(question);
    if (!m)
        return;
    const [, day, first, second] = m;
    if (first.includes(second) || second.includes(first) || [first, second].some(invalidCharge))
        return;
    const weekday = '(?:周|星期|礼拜)' + (/[日天]/u.test(day) ? '[日天]' : day);
    const context = weekday + '我(?:在([\\p{Script=Han}]{1,6}[店市场馆铺房坊]))?还?(?:买|订购?)了';
    const charge = (line, item) => exact(`${context}(?:(?:一?个)?小?${item}[，,]花了${money}|${money}的小?${item})`).exec(line);
    const direct = charge(a, first);
    const left = direct ?? charge(a, second);
    const right = charge(b, direct ? second : first);
    if (!left || !right || left[1] !== right[1] || invalidCharge(left[1] ?? ''))
        return;
    const amount = (record) => positiveInteger(record[2] ?? record[3]);
    const total = sum(amount(left), amount(right), first, second);
    if (total)
        return { ...total, sameWeek: true };
}
function costSum(question, [a, b]) {
    const m = sumRequest.exec(question);
    if (!m)
        return (projectSum(question, a, b) ?? shoppingSum(question, a, b) ?? discountedCost(question, a, b));
    const [, first, second, event, action] = m;
    if (first.includes(second) ||
        second.includes(first) ||
        [event, first, second].some(invalidCharge))
        return;
    const scope = '(?:这次|这回|本次)';
    const paid = '我(?:替大家|帮大家)?(?:先|也|又)?' + action + '了';
    const charge = (line, item) => {
        const label = item + (/[费钱]$/u.test(item) ? '' : '钱?');
        const topic = scope + event;
        const record = exact(`(?:${topic}${paid}${money}的${label}|${topic}的?${label}${paid}${money})`).exec(line);
        if (record)
            return positiveInteger(record[1] ?? record[2]);
        if (line !== b)
            return 0;
        const debit = exact(`${scope}?${event}的${label}${money}也从我(?:这儿|这里|这边|的卡里)扣了`);
        return positiveInteger(debit.exec(line)?.[1] ?? '');
    };
    const direct = charge(a, first);
    const left = direct || charge(a, second);
    const right = charge(b, direct ? second : first);
    return sum(left, right, event);
}
const party = '(俩|[一二两三四五六七八九十\\d]{1,3}个?人)';
const even = '(?:平摊|均摊|均分)';
const totalFee = '(?:总共|一共|合计|总计|共|(?:最后|最终)?结算)(?:是|为|花了)?' + money;
// A whole-order reduction applies once, after multiplying the per-person rate.
// The settled charge must also name the speaker as the party advancing it.
function advanced([, scope, event, action], a, b) {
    if (invalidCharge(event))
        return;
    const rate = exact(`(?:${scope})?${event}的([\\p{Script=Han}]{1,7}费)每人${money}[，,]` +
        `(?:报名|参加|参与)的(?:一共|总共|共)有?${numeral}个?人`).exec(a);
    if (!rate || invalidCharge(rate[1]))
        return;
    const [, fee, price, count] = rate;
    // Being asked to pay does not establish that I actually paid.
    const payer = action.startsWith('需要') ? '大家让我先垫上' : '我先?垫付?了';
    const receipt = exact(`(?:商家|店家)(?:收款|结账)时给我们整单减免?了${money}[，,]` + `${payer}这笔${fee}`).exec(b);
    if (!receipt)
        return;
    const each = positiveInteger(price), people = positiveInteger(count), off = positiveInteger(receipt[1]);
    const total = each * people - off;
    if (!each || people < 2 || !off || total < 0)
        return;
    const calculation = `${each} × ${people} − ${off} = ${total}`;
    return { answer: total + '元', calculation, anchors: [event, fee] };
}
// A merchant refund reduces the joint payment before the agreed equal split.
function refunded([, scope, event, unit], a, b) {
    if (invalidCharge(event))
        return;
    const group = unit === '人' ? '个?人' : unit;
    const payment = exact(`(?:之前|${scope})?我们${numeral}${group}一起${event}[，,](?:一共|总共|合计)付了${money}[，,]` +
        `(?:说好|商量好|约好)(?:最后|最终)?[各每]${unit}${even}`).exec(a);
    const refund = exact(`(?:商家|店家)(?:后来|随后)退[回还]了${money}(?:缺货款|货款|差价)?[，,]` +
        '(?:除此之外)?没有(?:其他|别的)费用').exec(b);
    if (!payment || !refund)
        return;
    const parts = positiveInteger(payment[1]), paid = positiveInteger(payment[2]), back = positiveInteger(refund[1]);
    if (parts < 2 || !back || paid < back || (paid - back) % parts)
        return;
    const share = (paid - back) / parts;
    const calculation = `(${paid} − ${back}) ÷ ${parts} = ${share}`;
    // The credit omits the order name. An earlier, unrelated payment
    // could also be the purchase it refers to.
    return { answer: share + '元', calculation, anchors: [event], completeHistory: true };
}
function divideFee(receipt, people, ...anchors) {
    const left = positiveInteger(receipt);
    const right = people === '俩' ? 2 : positiveInteger(people.replace(/个?人$/u, ''));
    if (!left || right < 2 || left % right)
        return;
    return { op: 'divide', left, right, unit: '元', anchors };
}
// Without a named outing the fee itself must bind both receipts. A
// per-person rate can be known even when the speaker's membership isn't.
function sharedFee(who, fee, [a, b]) {
    const anchors = fee.split('的');
    if (anchors.length > 2 ||
        anchors.some((s) => s.length < 2 || invalidCharge(s)) ||
        /上次|别的|原先|预计|计划|合计|分摊/u.test(fee))
        return;
    const outing = '(?:我(?:和|跟)(?:同学|朋友|同事|室友)们?去[\\p{Script=Han}]{2,6}[，,])?';
    const cost = exact(outing + fee + totalFee);
    const receipt = cost.exec(a) ?? cost.exec(b);
    if (!receipt || /没|未|不|以前|原本|上次|另|大约|约为/u.test(receipt.input))
        return;
    const line = receipt.input === a ? b : a;
    const member = '(?:我们|(?:算上我|我也算上|包括我)[，,]?)';
    const count = (who === '我' ? member : '(?:参加的|参与的|' + member + ')?') +
        '(?:一共|总共|共|正好)?' +
        party;
    const split = exact(count + '[，,]?(?:大家)?(?:(?:说好|商量好|约好)了?)?(?:一起)?' + even + fee).exec(line) ??
        exact(fee + '由?' + count + '(?:一起)?' + even).exec(line);
    if (split)
        return divideFee(receipt[1], split[1], ...anchors);
}
function share(question, lines) {
    const m = shareRequest.exec(question);
    if (!m) {
        const short = byFee.exec(question);
        if (short)
            return sharedFee(short[1], short[2], lines);
        const first = feeFirst.exec(question);
        if (first)
            return sharedFee(first[2], first[1], lines);
        return;
    }
    if (invalidCharge(m[1] + m[2]))
        return;
    const [, event, fee] = m;
    const outing = question.startsWith('去');
    const topic = (outing ? '(?:这趟|本次|这次)?去' : '(?:这次|这回|本次)') + event;
    const cost = exact(topic +
        (outing ? '(?:那次)?的' : '(?:订了[一二两三四五六七八九十\\d]{1,2}[晚天间辆])?[，,]?的?') +
        fee +
        totalFee);
    const headcount = exact(`${topic}我们(?:一共|总共|共)${party}[，,](?:说好|商量好|约好)了?${even}${fee}`);
    const agreement = exact('(?:我(?:和|跟|与)[\\p{Script=Han}]{2,4}(?:说好|商量好|约好)了[，,])?' +
        `${topic}的?${fee}[，,]?由?我(?:们)?${party}(?:一起)?${even}` +
        '(?:[，,][\\p{Script=Han}]{1,4}各自带)?');
    const [a, b] = lines;
    const receipt = cost.exec(a) ?? cost.exec(b);
    if (!receipt)
        return;
    const other = receipt.input === a ? b : a;
    const split = headcount.exec(other) ?? agreement.exec(other);
    if (!split || /(?:没有|别|不|没|未|他和|她和|无须|不用)/u.test(split.input))
        return;
    return divideFee(receipt[1], split[1], event, fee);
}
export function budgetPlan(question, [cap, total]) {
    const advance = advanceRequest.exec(question);
    if (advance)
        return advanced(advance, cap, total);
    const refund = refundRequest.exec(question);
    if (refund)
        return refunded(refund, cap, total);
    const q = request.exec(question);
    if (!q)
        return share(question, [cap, total]) ?? costSum(question, [cap, total]);
    if (invalid.test(q[2]))
        return;
    const [, when, category] = q;
    const [period, frequency] = periods.find(([p]) => exact(p).test(when));
    const term = category + '(?:的钱|钱)?';
    const cadence = `(?:${frequency}|${period})`;
    const budget = `(?:我的?)?${category}的?预算`;
    const forms = [
        `我(?:打算)?把${term}(?:控制|限制)在${frequency}${money}(?:之内|以内)`,
        `(?:我的?)?${cadence}${category}的?预算(?:是|为|定为|有)${money}`,
        `${budget}(?:是|为)?${cadence}${money}`,
    ];
    const max = exact(`(?:${forms.join('|')})`).exec(cap);
    const cumulative = '(?:已经|已)?(?:一共|总共|合计|累计|总计|共|到现在一共)(?:花了|花掉了?|用掉了?|用了|支出了?)';
    const completed = '(?:已|已经)(?:用掉了?|用了|花掉了?)';
    const used = exact(`我?${period}我?${term}(?:${cumulative}|${completed})${money}了?`).exec(total);
    if (!max || !used)
        return;
    const left = positiveInteger(max.slice(1).find(Boolean) ?? ''), right = positiveInteger(used[1]);
    if (!left || !right || left < right)
        return;
    return { op: 'subtract', left, right, unit: '元', anchors: [category] };
}
