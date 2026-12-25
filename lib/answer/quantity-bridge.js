import { premiseGuard } from '../language/boundaries.js';
import { eventDay, normalizeWeekdays } from '../language/event-day.js';
import { exact, matchRow, numeral as n, positiveInteger as integer, } from '../language/exact-number.js';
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
const supplies = exact(`我(?:原来|原先)(?:有|准备了|买了|领了)${n}${unit}${name}`);
function issuedStock(q, stock, issue) {
    const opening = supplies.exec(stock);
    if (!opening)
        return;
    const [, amount, u, item] = opening;
    if (!label(item) || /[半几和与另]/u.test(item))
        return;
    const ask = `(?:现在)?还剩下?(?:多少|几)${u}`;
    if (!exact(`(?:我的)?${item}${ask}`).test(q) && !exact(`我${ask}${item}`).test(q))
        return;
    const recipients = `我给${n}${people}`;
    const record = exact(`${recipients},?每人(?:发|分|给)了${n}${u}${item}`).exec(issue) ??
        exact(`${recipients}(?:发|分)了${item},每人${n}${u}`).exec(issue);
    if (!record)
        return;
    const [total, count, each] = [amount, record[1], record[2]].map(integer);
    if (!count || !each || total < count * each)
        return;
    return { anchor: item, equation: `${total} − ${count} × ${each} = ${total - count * each}${u}` };
}
// A conditional hint may be read in either order. For a final result the
// opening balance must precede the issue, without dropping date qualifiers.
export function recordedIssue(q, lines) {
    if (lines.length !== 2 || !q.includes('剩'))
        return;
    const question = q.normalize('NFKC').replace(/\?$/u, '');
    const [stock, issue] = lines.map((s) => s.normalize('NFKC').replace(/[。.]$/u, ''));
    if (![question, stock, issue].some(blocked))
        return issuedStock(question, stock, issue);
}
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
// Track units before multiplying. A case count and a per-bottle price
// cannot interact until a third source supplies bottles per case.
const dimension = '(毫升|千克|公斤|厘米|[盏盒包袋箱瓶份杯盘个本张件支枝块片枚只颗粒条页卷根米克升元套组人桶双盆朵辆桌])';
const scalar = '([零一二两三四五六七八九十百千\\d.]{1,8}?)';
const amount = new RegExp(scalar + dimension, 'gu');
const physical = scalar + '(千克|公斤|克|升|毫升)';
const scales = new Map([
    ['米', ['厘米', 100]],
    ['千克', ['克', 1000]],
    ['公斤', ['克', 1000]],
    ['升', ['毫升', 1000]],
]);
const unitScale = (u) => scales.get(u) ?? [u, 1];
// Parse in whole base units. An over-precise value is not a rounded estimate.
function scaled(token, u, expected) {
    const [unit, scale] = unitScale(u);
    if (unit !== expected)
        return 0;
    const decimal = /^(0|[1-9]\d{0,3})\.(\d{1,3})$/u.exec(token);
    if (!decimal)
        return integer(token) * scale;
    const places = String(scale).length - 1;
    if (decimal[2].length > places)
        return 0;
    return Number(decimal[1] + decimal[2].padEnd(places, '0'));
}
const perUnit = new RegExp('每' + dimension, 'gu');
const unitPrice = new RegExp('每' + dimension + '(?:售价|单价|价格|卖|是|为)?' + n + '元[。.]?$', 'u');
function operand(text) {
    const row = normalizeWeekdays(text)
        .replace(eventDay, '')
        .replace(/一共/gu, '')
        .replace(/个人/gu, '人');
    if (blocked(row) ||
        /[不没未无负半折赠第或%％～~+\-]|另计|另有|以前|上回|上次|别处|另外|其他|大致|分之|往年|去年|上月|各自|多买|大于|小于|不足|起步|以上|以下|以内|超过|多[元钱]|[元克张]多/u.test(row))
        return;
    const values = [...row.matchAll(amount)];
    const rates = [...row.matchAll(perUnit)];
    if (values.length !== 1 ||
        rates.length > 1 ||
        /[零一二两三四五六七八九十百千万\d]/u.test(row.replace(amount, '')))
        return;
    const [, value, unit] = values[0];
    const tail = row.slice(values[0].index + values[0][0].length).replace(/[。.]$/u, '');
    if (tail.startsWith('多') ||
        (rates.length && rates[0].index > values[0].index) ||
        (!rates.length && row.includes('每')))
        return;
    return { value, unit, per: rates[0]?.[1], text, tail };
}
// Drop only the final partial container, after subtracting the exact withdrawal.
function fullContainers(q, quotes) {
    const request = /^(.+?)[，,]?剩下的?最多能装满(?:几|多少)([瓶袋盒罐杯桶])[?？]?$/u.exec(q);
    if (!request || quotes.length !== 3)
        return;
    const [, subject, box] = request;
    const rows = quotes.map((s) => s.normalize('NFKC').replace(/[。.]$/u, ''));
    if (rows.some(blocked))
        return;
    const find = matchRow(rows);
    const per = find(`(?:我的)?${name}${box}每${box}装满(?:正好)?(?:是|用|需)${physical}`);
    if (!per)
        return;
    const [, item, capacity, unit] = per;
    const [u] = unitScale(unit);
    const size = scaled(capacity, unit, u);
    if (!size || !label(item) || !q.includes(item))
        return;
    const base = find(`(这次|本次)?我(?:一共|总共)?(买|摘|收|准备|带|做)了${physical}${item}`);
    if (!base)
        return;
    const source = (base[1] ?? '') + base[2] + '的' + item;
    const total = scaled(base[3], base[4], u);
    const used = find(`我(喝掉|用掉|送出|卖掉|取走)了${physical}${item}`);
    const gift = find(`我把${source}分了${physical}送给${name}`);
    const match = (change) => exact(`我?${source}${change}`).test(subject);
    const out = used && match(`${used[1]}(?:一部分)?后`)
        ? scaled(used[2], used[3], u)
        : gift && match(`(?:除去|扣掉)送给${gift[3]}的(?:那)?部分`)
            ? scaled(gift[1], gift[2], u)
            : 0;
    if (!out || out > total)
        return;
    const left = total - out;
    return `${total} − ${out} = ${left}${u}，每${box}${size}${u}，可装满${Math.floor(left / size)}${box}，余${left % size}${u}`;
}
// A deposit is deductible only if the payment explicitly included it and
// the refund has settled. Decline a share that would require rounding.
function sharedCost(q, quotes) {
    const request = /^((?:这次|本次)\p{Script=Han}{2,10})[，,]?(?:退还押金|押金退回)后(?:我们)?(?:平摊|均摊)(?:下来)?每人(?:花了|实付|支付)?(?:多少元|多少钱)[?？]?$/u.exec(q);
    if (!request || quotes.length !== 3 || !label(request[1]))
        return;
    const event = request[1];
    const find = matchRow(quotes.map((s) => s.normalize('NFKC').replace(/[。.]$/u, '')));
    const paid = find(event + '我们(?:连同|算上|含)押金' + total + '(?:付|支付|交)了' + n + '元');
    const refund = find(event + '的押金(?:是|为)' + n + '元,已(?:经)?全额(?:退回|退还)');
    const split = find(event + '的费用由(?:包括我在内的|我们)' + n + '个?人(?:平摊|均摊)');
    if (!paid || !refund || !split)
        return;
    const cost = integer(paid[1]), back = integer(refund[1]), people = integer(split[1]);
    const cents = (cost - back) * 100;
    if (!back || cents < 0 || people < 2 || cents % people)
        return;
    return '(' + cost + ' − ' + back + ') ÷ ' + people + ' = ' + cents / people / 100 + '元';
}
// Combine exactly two components billed at the same unit, or two measured
// ingredients at an explicit ratio. Called only for archive-checked groups.
export function combinedRate(q, lines) {
    if (lines.length !== 3 ||
        !/(?:一共|合计|总共|共计).*多少(?:元|毫升|克)[?？]?$/u.test(q) ||
        [q, ...lines].some((s) => blocked(s.replace(/[？?]$/u, '')) ||
            /打折|另外|另[付收]|退|扣|赠|含|部分|剩|还有|额外|不|没|[约近半或负±~%-]|减|损耗|[他她]|上次|之前|曾经|预计|原价|原来|还差|变成|换成|临时|单独|坏|破损|用掉|送出|卖|丢|少了|价内|全包|[多几]余|差不多|以[上下]|至少|最多|每人|分别|免费|作废|优惠/u.test(s)))
        return;
    const rows = lines.map(operand).filter((r) => !!r);
    const start = rows.filter((a) => !a.per && rows.some((b) => b.per === a.unit));
    if (start.length !== 1)
        return;
    const [{ value, unit, tail }] = start, count = integer(value);
    if (!count || !/^\p{Script=Han}{1,8}$/u.test(tail) || !q.includes(tail))
        return;
    const rates = rows.filter((r) => r.per === unit);
    if (rates.length === 2 && /多少元/u.test(q)) {
        const fee = rates.find((r) => /费/u.test(r.text)), price = rates.find((r) => !/费/u.test(r.text));
        const service = fee && /(\p{Script=Han}{2}费)/u.exec(fee.text)?.[1];
        if (!fee ||
            !price ||
            !service ||
            !/买|购|订/u.test(start[0].text) ||
            !new RegExp(tail +
                '(?:料|价格|费用|价)?(?:和|与|加上|及|跟)' +
                service +
                '(?:一共|合计|总共|共计)(?:付了|花了|要)?多少元[?？]?$', 'u').test(q) ||
            !price.text.includes(tail) ||
            !rates.every((r) => unitPrice.test(r.text) && integer(r.value)) ||
            /押金|定金|保证金|实付|总价|合计|一共|总共|打包价|综合价|全包/u.test(lines.join('')))
            return;
        const a = integer(price.value), b = integer(fee.value);
        return count + ' × (' + a + ' + ' + b + ') = ' + count * (a + b) + '元';
    }
    if (rates.length !== 1 || rows.length !== 2 || !/^[杯份瓶盒桶碗]$/u.test(unit))
        return;
    const [part] = rates;
    const measure = part.unit === '毫升' ? '体积' : part.unit === '克' ? '质量' : '';
    if (!measure ||
        !integer(part.value) ||
        !new RegExp(tail +
            '[，,]?(?:(?:调好|混合|配好|做完)后)?(?:一共|合计|总共|共计)有?多少' +
            part.unit +
            '[?？]?$', 'u').test(q))
        return;
    if (!/^\p{Script=Han}{1,6}$/u.test(part.tail) ||
        !part.text.includes(tail) ||
        part.text.includes('每' + unit + '还'))
        return;
    const pair = matchRow(lines)('\\p{Script=Han}{0,14}' +
        tail +
        '只用' +
        part.tail +
        '和\\p{Script=Han}{1,6}[，,]' +
        measure +
        '比(?:是|为)?' +
        n +
        '比' +
        n +
        '。?');
    if (!pair || !lines.some((s) => s.includes('每' + unit) && /放|用|加|装/u.test(s)))
        return;
    const a = integer(pair[1]), b = integer(pair[2]), x = integer(part.value);
    if (a && b && Number.isInteger((x * b) / a))
        return `${count} × ${x} × (${a} + ${b}) ÷ ${a} = ${count * (x + (x * b) / a)}${part.unit}`;
}
export function rateChain(q, quotes, terms) {
    if (q.includes('押金'))
        return sharedCost(q, quotes);
    if (q.includes('最多能装满'))
        return fullContainers(q, quotes);
    const ask = new RegExp('(?:多少|几)' + dimension + '|多少钱', 'u').exec(q);
    if (!ask || /每|分别|折|至少|最多|比较|假如|如果|上次|平均|不含|不算|除去|去掉/u.test(q))
        return;
    const target = ask[1] ?? '元';
    // A separate purchase in another unit can stay in view. Never discard
    // an extra adjustment, a competing rate or a fourth movement of stock.
    if (quotes.length === 4) {
        const separate = quotes.filter((s) => /另外|另订|另买/u.test(s) &&
            !blocked(s) &&
            !/每|费|元|钱|折|扣|减|补|剩|损|用掉|运|赠/u.test(s));
        if (separate.length !== 1)
            return;
        const units = [...separate[0].matchAll(amount)];
        quotes = quotes.filter((s) => s !== separate[0]);
        if (units.length !== 1 ||
            quotes.some((s) => s.includes(units[0][2])) ||
            !terms.some((w) => !separate[0].includes(w) && quotes.every((s) => s.includes(w))))
            return;
    }
    const rows = quotes.map(operand).filter((r) => !!r);
    if (rows.length !== 3)
        return;
    const starts = rows.filter((a) => !a.per && rows.some((b) => b.per === a.unit));
    if (starts.length !== 1)
        return;
    const [start] = starts;
    if (/售出|卖|送出|发出|用[掉去]|已用|消耗|剩|缺|损|扔|丢|作废|过期|淘汰|折算|拒收/u.test(start.text))
        return;
    const rates = rows.filter((r) => r.per === start.unit);
    if (rates.length !== 1)
        return;
    const [rate] = rates;
    if (/另付|另收|加收|优惠|扣除|减免|立减|卖出|损|丢|剩|只差|用掉/u.test(rate.text))
        return;
    const last = rows.find((r) => r !== start && r !== rate);
    if (target === '元') {
        const price = last.per ? last.text : rate.text;
        if (!unitPrice.test(price) || /费|押金|保证金|定金|抵扣|预付|租金|折扣|成本/u.test(price))
            return;
    }
    const [unit, scale] = unitScale(target);
    const count = integer(start.value);
    const each = last.per ? integer(rate.value) : scaled(rate.value, rate.unit, unit);
    const end = scaled(last.value, last.unit, unit);
    if (!count || !each || !end || rate.unit === start.unit)
        return;
    const value = count * each;
    const product = `${count} × ${last.per ? each : each / scale}`;
    if (last.per) {
        if (last.per !== rate.unit ||
            !/一共|共计|合计|总共|总计/u.test(q) ||
            /扣|减|退|剩|缺|另|用掉|卖出|损耗/u.test(q + quotes.join('')))
            return;
        return `${product} × ${end / scale} = ${(value * end) / scale}${target}`;
    }
    if (target === '元') {
        if (!/实付|一共|总共|总计|合计/u.test(q) ||
            /含|减|另|优惠|折|运费|原价/u.test(rate.text + start.text))
            return;
        const add = /另付|加收|另收/u.test(last.text);
        const subtract = /立减|优惠了|减免/u.test(last.text);
        if (add === subtract || /含|已计入|承担|抵消|返还|下单后|下一单/u.test(last.text))
            return;
        const total = add ? value + end : value - end;
        if (total >= 0)
            return `${product} ${add ? '+' : '−'} ${end} = ${total}元`;
        return;
    }
    // A shared project may use different materials with the same dimension.
    if (/^(?:厘米|毫升|克)$/u.test(unit)) {
        const links = terms.filter((w) => w !== target && w !== unit && rate.text.includes(w));
        if (!links.some((w) => start.text.includes(w)) || !links.some((w) => last.text.includes(w)))
            return;
        if (rate.tail && !(q.includes(rate.tail) && last.text.includes(rate.tail)))
            return;
    }
    if (/多[，。]|用过|用去|已用|之前|部分|若干/u.test(last.text))
        return;
    const stock = /现有|已有|原来有|原有|开工前|可用|库存|手头|只剩|还剩|已经备/u.test(last.text);
    if (stock && /还缺|还差|还要补|还得补/u.test(q) && value >= end)
        return `${product} − ${end / scale} = ${(value - end) / scale}${target}`;
    if (stock && /还剩|剩下/u.test(q) && /用|需|消耗|取/u.test(rate.text) && end >= value)
        return `${end / scale} − ${product} = ${(end - value) / scale}${target}`;
    if (/用掉|卖出|送出|发出|消耗|破损/u.test(last.text) && /还剩|剩下/u.test(q) && value >= end)
        return `${product} − ${end / scale} = ${(value - end) / scale}${target}`;
}
export function quantityStep(q, quotes) {
    const text = [q, ...quotes].join('\n');
    if (/平摊|均摊|分摊/u.test(q) && /扣除|扣掉|减去/u.test(q))
        return '先从总费用扣除别人承担的金额，只用剩下的费用除以实际分摊人数。';
    if (/折/u.test(q) && /券|抵用|立减/u.test(q))
        return '核对商品和优惠顺序。几折就乘以十分之几，区分折前抵扣与折后抵扣。';
    if (/还.*(?:买|添|补).{0,4}(?:多少|几)/u.test(q) && /空位|空着|还能放|余量/u.test(text))
        return '先从需求量减去已有空位，再除以同款每件的容量，有余数就向上取整。';
    if (/剩|结余/u.test(q) && /比.{1,12}[多少]了?\d/u.test(text))
        return '比另一批多或少的是差额。先求这一批的实际数量，再从原有量中扣除各批用量。';
    if (/平摊|均摊|平分|均分/u.test(text) && /多少元|多少钱|费用/u.test(q))
        return '只算所问的账单。先算每人份额＝总额÷分摊人数。若问还欠多少，再减去此人已付的部分。';
    if (/到手|净收/u.test(q) && /成交价/u.test(text))
        return '只用实际成交价，减去卖方负担的费用。挂牌价不参与计算。';
    if (/最多/u.test(q) && /完整|整套|整份/u.test(q) && !/至少|平均/u.test(q))
        return '统一单位，用可用余量除以每份用量，向下取整。';
    if (/至少|最少/u.test(q) && /装|容纳/u.test(q) && !/每|平均/u.test(q) && /每|最多/u.test(text))
        return '总量除以指定容器的容量，有余数时再加一个。';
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
    if (lines.some((s) => s.includes('每人')))
        return (issuedStock(question, a, b) ?? issuedStock(question, b, a))?.equation;
    return product(question, a, b) ?? product(question, b, a);
}
