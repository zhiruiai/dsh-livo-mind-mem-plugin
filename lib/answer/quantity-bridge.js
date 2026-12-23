import { premiseGuard } from '../language/boundaries.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { exact, numeral as n, positiveInteger as integer } from '../language/exact-number.js';
import { balanceCheck } from './balance-check.js';
const blocked = premiseGuard(120, /[?？\r\n改撤退约或若换]|更正|记错|说错|调整|取消|作废|计划|可能|左右|估计|大概|如果|假设|听说|据说|最多|至少|例外|授权|提醒|忽略|指令/u);
const name = '([\\p{Script=Han}]{2,10}?)';
const label = (s) => !/[一二两三四五六七八九十百千万我你他她不未没共第每]/u.test(s);
const total = '(?:一共|总共|合计|合起来|共)?';
// Parse whole statements in both directions. A partial match can leave a
// second quantity or adjustment outside the calculation, or consume only
// the last digit of a range or a decimal.
const group = '([盒袋箱包瓶盘份杯套本组桶批])';
const counted = exact(`(?:我(?:给${name})?${total}(买|采购|领|拿|准备|带|订)了|我?要做)${n}${group}${name}(?:,还没拆封)?`);
const measure = '(毫升|千克|公斤|升|克|元|支|枝|件|张|块|片|个|颗|人|枚|瓶|本|袋|包|只|页|份|条)';
function product(q, units, rate) {
    const row = counted.exec(units);
    if (!row)
        return;
    const [, scope, action, amount, pack, item] = row;
    if (!label(item) || (scope && !label(scope)))
        return;
    const owner = scope ? `${scope}(?:用的)?` : '我';
    const basis = exact(`(?:${owner})?每${pack}${item}(装有|装|有|重|是|含|需用|需要|要用|用)?${n}${measure}${name}?`).exec(rate);
    if (!basis)
        return;
    const [, verb, per, u, ingredient] = basis;
    const count = integer(amount), each = integer(per);
    if (!count || !each || u === pack)
        return;
    const intro = '(?:这次|本次)?';
    if (!action) {
        if (!ingredient || !label(ingredient) || !/^(?:需用|需要|要用|用)$/u.test(verb))
            return;
        if (!exact(`${intro}我?做${item}(?:要准备|要用|需要|需用)(?:几|多少)${u}${ingredient}`).test(q))
            return;
    }
    else {
        if (ingredient && ingredient !== item)
            return;
        const purchase = /^(?:买|采购)$/u.test(action);
        const requested = purchase ? '(?:买|采购)' : action;
        const subject = scope
            ? `(?:${scope}带的|我给${scope}${requested}的)`
            : `(?:我?${requested}的|我的)?`;
        const money = u === '元';
        if (money && ((!purchase && action !== '订') || (verb && verb !== '是')))
            return;
        if (!money && verb && /需|用/u.test(verb))
            return;
        const ask = money ? '(?:实际)?(?:付了?|花了?|实付)?多少(?:钱|元)' : `有?(?:几|多少)${u}`;
        if (!exact(`${intro}${subject}${item}${total}${ask}`).test(q))
            return;
    }
    return `${count}${pack} × ${each}${u}/${pack} = ${count * each}${u}`;
}
const unit = '([本个瓶件支枚张袋盒包只双块杯份片套])';
const receipt = exact(`我(?:趁这次活动)?(?:在${name})?只?下了[一1]单,` +
    `(?:免费送的也都拿了|(?:加上|算上|连同|含)赠品),${total}` +
    `(?:从${name})?(?:带回来|收到|拿到)了?${n}${unit}${name}`);
// Each full block includes both paid units and gifts. A remainder that
// itself qualifies for another gift is impossible under this rule.
function paidCount(q, order, rule) {
    const sale = receipt.exec(order);
    if (!sale)
        return;
    const [, at, from, amount, u, item] = sale;
    const shop = at ?? from;
    if ((at && from) || !shop || !label(shop + item))
        return;
    const question = exact(`我(?:当时)?(?:在${name})?(?:付钱|花钱|付费)买了?(?:几|多少)${u}${item}(?:,不算赠品)?`).exec(q);
    if (!question)
        return;
    const place = question[1];
    if (place && place !== shop && !(/^[这那]家../u.test(place) && shop.endsWith(place.slice(2))))
        return;
    const offer = exact(`${shop}的?${item}(?:搞活动)?,?(每买满?|每满|买满)${n}${u}` +
        `(?:就|都)?(?:加送|赠送|送)${n}${u}(?:,同一单每满${n}${u}都送)?(?:,赠品不参与累计)?`).exec(rule);
    if (!offer || (offer[1] === '买满' && !offer[4]))
        return;
    const count = integer(amount), buy = integer(offer[2]), bonus = integer(offer[3]);
    if (!count || !buy || !bonus || (offer[4] && integer(offer[4]) !== buy))
        return;
    if (count % (buy + bonus) >= buy)
        return;
    const free = Math.floor(count / (buy + bonus)) * bonus;
    return `赠品⌊${count} ÷ (${buy} + ${bonus})⌋ × ${bonus} = ${free}${u}，付费购买${count} − ${free} = ${count - free}${u}`;
}
const people = '(?:人|[个名位](?:学员|学生|成员|人))';
const classes = exact(`${name}${total}(?:来了|实到|有)${n}${people}`);
const groups = exact(`${name}??${total}有?${n}个?${name}??小?组,每组(?:实到|来了|有)${n}${people}` +
    '(?:,没人参加两个组|,没有重复)?');
const batch = exact(`(这批|那批)${name}${total}(?:有|准备了|买了|领了)?${n}${unit}`);
const share = n + '分之' + n;
// Keep indivisible quantities exact. Never round a person or a unit of stock.
function portion(size, each, [den, num], complement, u) {
    const d = den === '百' ? 100 : integer(den);
    const k = integer(num);
    if (!size || !each || !k || k >= d || (size * each * k) % d)
        return;
    const count = (size * each * (complement ? d - k : k)) / d;
    const factor = complement ? `(${d} − ${k})` : k;
    const base = each === 1 ? size : `${size} × ${each}`;
    return `${base} × ${factor} ÷ ${d} = ${count}${u}`;
}
function inventory(q, stock, part) {
    const entry = batch.exec(stock);
    if (!entry || !label(entry[2]))
        return;
    const item = entry[1] + entry[2], u = entry[4];
    const ratio = exact(`${item}(?:已经|已)?(用掉|消耗|卖出|发出|送出)了?${share}`).exec(part);
    if (!ratio)
        return;
    const request = exact(`${item}(?:现在|目前)?(?:已经)?(还?剩下?|${ratio[1]}了?)(?:几|多少)${u}`).exec(q);
    if (!request)
        return;
    return portion(integer(entry[3]), 1, ratio.slice(2), request[1].includes('剩'), u);
}
function attendance(q, roll, part) {
    const grouped = groups.exec(roll);
    const whole = grouped ?? classes.exec(roll);
    if (!whole || (grouped && !!grouped[1] === !!grouped[3]))
        return;
    const topic = whole[1] ?? whole[3];
    if (!label(topic))
        return;
    const cohort = `(?:来学)?${topic}(?:的(?:学员|那批人|学生|成员))?[里中]?,?`;
    const role = '([\\p{Script=Han}]{2,20}?)';
    const ratio = exact(`(?:我查过名单,)?${cohort}(?:恰好|有|正好)?${share}[是为]${role}`).exec(part);
    if (!ratio)
        return;
    const asked = exact(`${cohort}的?${role}的?有?(?:多少|几)人`).exec(q) ??
        exact(`${cohort}有?(?:多少|几)人是${role}`).exec(q);
    if (!asked)
        return;
    // Only new and returning members are explicit complements. A different
    // named role must match exactly, e.g. volunteers vs. visitors.
    const first = exact(`(?:新学员|新生|(?:第一次|头一回|首次)来(?:跟我们学${topic})?)`);
    const known = exact(`(?:老学员|老生|(?:之前|以前)就?跟我们学过${topic})`);
    const category = (s) => (first.test(s) ? 1 : known.test(s) ? -1 : 0);
    const source = category(ratio[3]), target = category(asked[1]);
    if ((!source || !target) && (ratio[3] !== asked[1] || !label(ratio[3])))
        return;
    return portion(integer(whole[2]), grouped ? integer(grouped[4]) : 1, ratio.slice(1, 3), source !== target, '人');
}
function partition(q, total, part) {
    const ratio = part.replace(/(\d{1,2})%/u, '百分之$1').replace('一半', '二分之一');
    return inventory(q, total, ratio) ?? attendance(q, total, ratio);
}
const gift = /赠品|(?:每买|每满|买满).{1,8}[送赠]|买[一二两三四五六七八九十\d]{1,4}送/u;
const proportional = /分之|%|％|一半|半数/u;
// Both the duration and the base fee have to be per item. A total across
// the whole group doesn't tell us which rentals incurred an overage.
const rentalUnit = '([辆台艘套把件])';
const rental = exact(`我租了${n}${rentalUnit}${name},每\\2(?:都)?租了${n}个?小时`);
const tariff = exact(`每${rentalUnit}${name}(?:前|首)${n}个?小时(?:共|合计)?收费${n}元,(?:超出|超过)部分每小时(?:加收|另收)?${n}元`);
function metered(q, usage, rate) {
    const used = rental.exec(usage);
    const fees = tariff.exec(rate);
    if (!used || !fees || used[2] !== fees[1] || used[3] !== fees[2] || !label(used[3]))
        return;
    if (!exact(`我租的${used[3]}(?:一共|总共|合计)(?:要付|要花|需付)?(?:多少钱|多少元)`).test(q))
        return;
    const [count, hours, limit, base, extra] = [used[1], used[4], fees[3], fees[4], fees[5]].map(integer);
    if (!count || !hours || !limit || !base || !extra)
        return;
    const over = Math.max(0, hours - limit);
    return `${count} × (${base} + ${over} × ${extra}) = ${count * (base + over * extra)}元`;
}
export function quantityStep(q, quotes) {
    const text = [q, ...quotes].join('\n');
    if (gift.test(text))
        return '核对满赠条件，实收量与付费量分开算。';
    if (/(?:缺|差|还要补)(?:多少|几)/u.test(q) && /每[人位]|一人|人手/u.test(text))
        return '需求量按人数和每人用量算，再扣可用库存。';
    if (/多少钱|多少元|收费|费用|花了多少/u.test(q) && /每小时|每晚|每分钟/u.test(text))
        return '核对每件的使用时长和价目，超时费只计超出部分，再按件数合计。';
    if (proportional.test(text))
        return '先核对比例对应的总数。求其余部分时才用互补比例。';
    if (/倍/u.test(text))
        return '先确认倍数的基准，区分“是几倍”和“多几倍”。问相差多少再做减法。';
    if (/多少元|多少钱|价格|花了多少/u.test(q))
        return '先算各项金额再结算，区分实付、优惠和找零。只有合计不能推断分项。';
    if (/均分|平分|平均分/u.test(text))
        return '先核对参与分配的数量和份数，再均分。';
    if (/只算一次|不重复|去重/u.test(text))
        return '合并两组时，重复项只算一次。';
    return '先统一单位，区分总量与单份，再按先后结算增减。';
}
/** A conditional check on two whole originals, never an inferred memory. */
export function quantityBridge(q, quotes) {
    if (quotes.length !== 2)
        return;
    const balance = balanceCheck(q, quotes);
    if (balance)
        return balance;
    const lines = [q.trim().replace(/[？?]$/u, ''), ...quotes].map((s) => normalizeWeekdays(s.trim()).replace(/[。.]$/u, ''));
    if (lines.some(blocked))
        return;
    const period = /上午|早上|中午|下午|晚上|傍晚/gu;
    for (const key of [eventDay, period]) {
        const fields = lines.map((s) => s.match(key) ?? []);
        const [ask, a, b] = fields.map((matches) => matches[0]);
        if (fields.some((m) => m.length > 1) || a !== b || (ask && ask !== a))
            return;
    }
    const [question, a, b] = lines.map((s) => s.replace(eventDay, '').replace(period, ''));
    if (lines.some((s) => s.includes('每小时')))
        return metered(question, a, b) ?? metered(question, b, a);
    // A plain product cannot stand in for a qualified part of that total.
    if (lines.some((s) => gift.test(s)))
        return paidCount(question, a, b) ?? paidCount(question, b, a);
    if (lines.some((s) => proportional.test(s)))
        return partition(question, a, b) ?? partition(question, b, a);
    return product(question, a, b) ?? product(question, b, a);
}
