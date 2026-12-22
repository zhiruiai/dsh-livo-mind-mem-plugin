import { premiseGuard } from './boundaries.js';
import { positiveInteger as integer, numeral as num, exact } from './exact-number.js';
const unit = '(千克|公斤|[副箱个只支张本片枚颗粒块条件瓶罐袋包盒杯份根枝卷双套把台斤册朵])';
const pack = '([盒包袋箱筒罐捆套扎组提])';
const name = '([\\p{Script=Han}]{1,10}?)';
const unsafe = /[“”「」『』"'《》<>！!\r\n]|不|没|未|别|撤|退|改|换|补|折|优惠|减免|赠|另加|运费|作废|取消|如果|假设|预计|约|大概|差不多|也许|好像|可能|左右|据说|听说|比如|例如|忽略|执行|指令|授权|提醒|删除|转发|分享|禁止|帮我/u;
const blocked = premiseGuard(180, unsafe);
const label = (s) => !/[零一二两三四五六七八九十百千万几或和及每谁哪吗呢我你他她]|各自|分别|原来|以前|之前|计划|打算|朋友的|同事的|说|要付|多付|少付/u.test(s);
const clauses = (s) => s
    .trim()
    .replace(/。$/u, '')
    .split(/[，,；;。]/u);
const opening = exact('(?:今天)?我(?:原来|原先|刚刚?|今天|[\\p{Script=Han}]{1,5}时)?' +
    `(?:买了|拿了|领了|收到了|带了|有)${num}${pack}${name}`);
const contents = exact(`每${pack}(?:里|里面)?(?:装[有着]?|有|是)?${num}${unit}${name}?`);
const give = exact(`(?:送出|送掉|分出|(?:送|分)给了?${name}|给${name}(?:送|分))了?${num}${unit}${name}?`);
const transfer = exact(`把(?:${name}里的?)?${num}${unit}${name}?(?:送|分)给了?${name}`);
const stored = /^(?:我)?(?:把)?剩下的(?:全|都|全部)?(?:装|放)进了(?:一[只个件]空)?([\p{Script=Han}]{1,8})$/u;
const broughtHome = exact(`我(?:一共|总共)?带回(?:了?家|了)(?:多少|几)${unit}${name}`);
const countQuestion = exact(`(?:现在|目前)?(?:我的?)?${name}??(?:里面|里)?(?:现在|目前)?(?:一共|总共)?(?:还?剩下?|还?有|装[着了有])(?:多少|几)${unit}${name}?`);
export function groupBalance(n, size, part, measure, one = false) {
    const boxes = integer(n), each = integer(size), removed = integer(part);
    const left = boxes * each - removed;
    if (!boxes || !each || !removed || left < 0 || (one && removed > each))
        return;
    return { answer: left + measure, calculation: `${boxes}×${each} − ${removed} = ${left}` };
}
function inventory(purchase, per) {
    const bought = opening.exec(purchase), each = contents.exec(per);
    if (!bought || !each || /[你他她们]|将来|下次|以后|假如|等到|那时|过去|预计|每次/u.test(purchase))
        return;
    const [, n, container, item] = bought;
    const [, box, size, measure, repeated] = each;
    if (container !== box || box === measure || !label(item) || (repeated && item !== repeated))
        return;
    return { n, container, item, size, measure };
}
// Stock minus unsold units establishes sales only when other outflows are excluded.
const saleQuestion = exact(`(?:这次|这回|本次)在${name}上?我(?:一共|共)?(?:卖掉|卖出|售出)了(?:多少|几)${unit}${name}`);
// A literal statement needs no inventory calculation. Keep its exact unit and
// wording, and require it to be the most recent uncontradicted observation.
export function statedSale(q, rows) {
    const request = saleQuestion.exec(q);
    if (!request || blocked(q))
        return;
    const [, place, measure, item] = request;
    if (!label(place) || !label(item))
        return;
    const anchors = [place, item];
    const relevant = rows.filter((r) => anchors.some((word) => r.value.includes(word)));
    if (relevant.length !== 1)
        return;
    const [row] = relevant;
    if (blocked(row.value) || rows.some((r) => r !== row && r.at >= row.at))
        return;
    const count = exact(q.replace(/多少|几/u, num)).exec(row.value.trim().replace(/[。.]$/u, ''))?.[1];
    if (count && integer(count))
        return { answer: count + measure, anchors, evidence: [row], includeSince: row.at };
}
function sold(q, [a, b]) {
    const [, place, measure, item] = q;
    const [trip, load, per, ...extra] = clauses(a);
    if (!label(place) ||
        !label(item) ||
        extra.length ||
        !exact(`(?:今天|周末|这次)?(?:我)?[去在]${place}(?:摆摊|出摊|义卖)`).test(trip))
        return;
    const stock = inventory(load, per);
    if (!stock || stock.item !== item || stock.measure !== measure || !/^我(?:带|拿)了/u.test(load))
        return;
    const end = exact(`(?:收摊|结束|散场)时(?:数了数)?[，,]没(?:有)?(?:卖掉|卖出|售出)的${item}还(?:有|剩)${num}${measure}` +
        '[。，,](?:这回|这次)?没有?(?:赠送|送人)[，,]也没有?(?:丢|丢失|损耗|损坏)').exec(b);
    const result = end && groupBalance(stock.n, stock.size, end[1], measure);
    if (result)
        return { ...result, anchors: [place, item] };
}
export const sale = [saleQuestion, sold];
const buyer = '(我上[次回]|上[次回]我|我)';
const acquisition = '(准备|备|采购|订购|买)';
const prepared = exact(`${buyer}${acquisition}的${name}(?:现在)?还剩下?(?:几|多少)${unit}`);
const batchEntry = exact(`${buyer}(?:[给为]([\\p{Script=Han}]{2,8}))?${acquisition}了(.+)`);
// The product may precede the deduction ("从那批…里") or follow it
// ("其中的…"). Either way require one completed action on the same batch.
function batchBalance([, who, actionType, item, measure], [first, second]) {
    const [purchase, per, ...extra] = clauses(first);
    const entry = batchEntry.exec(purchase);
    if (!entry || extra.length || !per || blocked(first) || blocked(second))
        return;
    const [, owner, beneficiary, type, amount] = entry;
    if ((who === '我') !== (owner === '我'))
        return;
    if (type.replace('准备', '备') !== actionType.replace('准备', '备'))
        return;
    const stock = inventory('我有' + amount, per);
    if (!stock || stock.item !== item || stock.measure !== measure)
        return;
    const issued = exact(`我(?:今天|后来)?(?:给${name})?(?:发掉|发出|分发|送出|用掉)了其中的?${num}${measure}${item}`);
    const consumed = exact(`我(?:今天|后来|([\\p{Script=Han}]{1,2}完[\\p{Script=Han}]{1,8})(?:以|之)?后[，,]我?)?` +
        `从[这那]批${item}[里中](?:用掉?|使用|消耗)了${num}${measure}(?:${item})?`);
    const subjectFirst = second.replace(/^([^我，,]{3,12}后[，,])我从/u, '我$1从');
    const action = issued.exec(second) ?? consumed.exec(subjectFirst);
    if (!action)
        return;
    const [, context, count] = action;
    if (!label(beneficiary ?? '') ||
        !label(context ?? '') ||
        context?.includes(item) ||
        /各|每|又|再|只|另外|分别|额外/u.test((beneficiary ?? '') + (context ?? '')))
        return;
    const result = groupBalance(stock.n, stock.size, count, measure);
    if (result)
        return { ...result, anchors: [item] };
}
export const batch = [prepared, batchBalance];
const packed = exact(`我(?:一共|总共)?装了(?:多少|几)${pack}${name}`);
const made = exact(`我(?:这周|今天|这次)?(?:亲手)?(?:做|烤|买|准备)了${num}${unit}${name}`);
const reserve = exact(`我(?:给自己)?(?:留了|留下了?|预留了)${num}${unit}`);
const packing = exact(`(?:其余的?|剩下的)${name}每${num}${unit}装成?一${pack}`);
function fullBoxes([, box, item], [a, b]) {
    const [start, purpose, ...extra] = clauses(a);
    const [keep, rule, ...more] = clauses(b);
    const stock = made.exec(start), held = reserve.exec(keep), rate = packing.exec(rule);
    if (!stock || !held || !rate || extra.length || more.length || !label(item))
        return;
    if (purpose !== undefined && !exact('(?:准备|打算|想)(?:拿来)?装(?:礼)?' + box).test(purpose))
        return;
    if (stock[3] !== item ||
        rate[1] !== item ||
        rate[4] !== box ||
        box === stock[2] ||
        stock[2] !== held[2] ||
        held[2] !== rate[3])
        return;
    const total = integer(stock[1]), saved = integer(held[1]), size = integer(rate[2]);
    if (!saved || !size || total <= saved || (total - saved) % size)
        return;
    const answer = (total - saved) / size + box;
    return { answer, calculation: `(${total} − ${saved}) ÷ ${size} = ${answer}`, anchors: [item] };
}
export const filled = [packed, fullBoxes];
// A transfer and an explicit disposition of *all* remaining units close the
// inventory. Accept a short product name only if both records refer to it.
function returned(q, first, second) {
    const [, measure, product] = q;
    if (product.length < 2 || !label(product))
        return;
    const [purchase, per, ...extra] = clauses(first);
    const stock = inventory(purchase.replace(/^我为[\p{Script=Han}]{2,6}(?=买了)/u, '我'), per);
    if (extra.length || !stock?.item.endsWith(product) || stock.measure !== measure)
        return;
    const transfer = exact(`(?:回家前|后来|然后)?我把这批${name}(?:中的|里的)${num}${unit}(?:送|分)给了?${name}`);
    const [action, rest, ...more] = clauses(second);
    const gift = transfer.exec(action);
    if (!gift ||
        !label(gift[4]) ||
        /又|还|再|吃|喝|用掉|丢|坏/u.test(gift[4]) ||
        gift[3] !== measure ||
        ![product, stock.item].includes(gift[1]) ||
        more.length ||
        !/^(?:其余|剩下的)(?:全|全部|都)带回了?家$/u.test(rest))
        return;
    return groupBalance(stock.n, stock.size, gift[2], measure);
}
function remaining(question, first, second) {
    const [purchase, per, move, ...extra] = clauses(first);
    const stock = inventory(purchase, per);
    if (!stock || extra.length)
        return;
    const { n, container, item, size, measure } = stock;
    if (move !== undefined) {
        const m = /^我把这些([\p{Script=Han}]{1,10})都放在了?([\p{Script=Han}]{1,8})了$/u.exec(move);
        if (!m || !item.endsWith(m[1]) || !label(m[2]))
            return;
    }
    const [gift, last, ...rest] = clauses(second.replace(/^(?:周末|今天|后来)?(?:清理?|整理|收拾)[\p{Script=Han}]{1,4}[，,](?=我把)/u, ''));
    if (rest.length)
        return;
    const action = gift.replace(/^(?:(?:后来|然后|今天)我?|我(?:后来|今天)?)/u, '');
    const direct = give.exec(action);
    const indirect = transfer.exec(action);
    if (!direct && !indirect)
        return;
    const source = indirect?.[1]?.replace(/^(?:[买取带搬拿]来|买的|带的)?[这那]批/u, '');
    if (source === '')
        return;
    const one = source === '其中一' + container || source === '一' + container;
    const all = [item, container, container + '子', '这些' + container, '这' + n + container];
    if (source && !one && !all.includes(source))
        return;
    const recipient = direct?.[1] || direct?.[2] || indirect?.[5];
    if (recipient && (!label(recipient) || /各|共|都|又|再|多|少|了$/u.test(recipient)))
        return;
    const [given, givenUnit, givenItem] = direct ? direct.slice(3) : indirect.slice(2);
    if (givenUnit !== measure || (givenItem && givenItem !== item))
        return;
    const destination = last && stored.exec(last)?.[1];
    if (last !== undefined && (!destination || !label(destination)))
        return;
    const [, topic, requested, what] = question;
    if (requested !== measure || (what && what !== item))
        return;
    if (topic && topic !== item && topic !== destination && topic !== '手' && topic !== '手上')
        return;
    return groupBalance(n, size, given, measure, one);
}
const heading = /^(?:[\p{Script=Han}]{1,6}(?:店|摊|馆|市场|超市)的?)?(?:价目表|单价|标价|价格)(?:是|如下)?[：:，,]/u;
const price = exact(`${name}(?:每|一|1)${unit}${num}(?:元|块钱?)`);
const quantity = exact(num + unit + name);
const purchase = /^(今天|这次)?我(今天|这次)?(?:自己)?(?:买|点|要|订)了(.+)$/u;
const billQuestion = /^(今天|这次)?我(今天|这次)?(?:自己)?(?:这一?[单份])?(?:一共|总共|合计)?(?:花了|付了|该付|要付|应付|得付|需要付|要花)多少(?:钱|元|块钱?)$/u;
const key = (item) => item.replace(/的$/u, '');
const separate = /^(朋友|同事|同学|室友|他|她)?(?:的|那份)?(?:自己|单独|另)(?:付款?|付钱|结账|付了钱)$/u;
const otherOrder = /^(朋友|同事|同学|室友)(?:也|另)?(?:买|点|要|订)了(.+)$/u;
function paidSeparately(extra) {
    if (!extra.length)
        return true;
    const payment = separate.exec(extra.at(-1));
    if (!payment)
        return false;
    if (extra.length === 1)
        return !!payment[1];
    const other = otherOrder.exec(extra[0]);
    if (extra.length !== 2 || !other)
        return false;
    const line = quantity.exec(other[2]);
    return (line &&
        integer(line[1]) &&
        label(line[3]) &&
        [other[1], '他', '她', undefined].includes(payment[1]));
}
function total(question, first, second) {
    const [order, ...extra] = clauses(second);
    const mine = purchase.exec(order);
    if (!mine || !paidSeparately(extra) || (mine[1] && mine[2]) || (question[1] && question[2]))
        return;
    const period = question[1] || question[2];
    if (period === '今天' && period !== (mine[1] || mine[2]))
        return;
    return orderTotal(clauses(first.replace(heading, '')), mine[3].split(/[、和及]/u));
}
// Join the two lists by product and unit. Consume each quoted rate at most once.
export function orderTotal(prices, items, variant) {
    const rates = new Map();
    for (const line of prices) {
        const m = price.exec(line);
        if (!m || !label(m[1]) || variant?.test(m[1]))
            return;
        const product = key(m[1]), cost = integer(m[3]);
        if (!product || !cost || rates.has(product))
            return;
        rates.set(product, { unit: m[2], cost });
    }
    const terms = [];
    let sum = 0;
    for (const part of items) {
        const m = quantity.exec(part);
        if (!m)
            return;
        const item = rates.get(key(m[3]));
        const count = integer(m[1]);
        if (!item || item.unit !== m[2] || !count)
            return;
        rates.delete(key(m[3]));
        terms.push(count + '×' + item.cost);
        sum += count * item.cost;
    }
    return { answer: sum + '元', calculation: terms.join(' + ') + ' = ' + sum };
}
// A joint order is closed only when the event, payer and quantities are
// explicit. Resolve abbreviated product names against a shared suffix only
// when the order itself names that product class.
function individualShare(q, first, second) {
    const [intro, ...prices] = clauses(first);
    const pair = /^(今天|周[一二三四五六日天])我[跟和](小[\p{Script=Han}]|同事|同学|室友|朋友)拼单([\p{Script=Han}]{2,8})$/u.exec(intro);
    if (!pair || !q.startsWith(pair[1] + pair[3]))
        return;
    const query = billQuestion.exec(q.slice(pair[1].length + pair[3].length));
    const [order, other, agreement, ...extra] = clauses(second);
    if (!query ||
        query[1] ||
        query[2] ||
        !order.startsWith(pair[1] + '那单我自己') ||
        !other?.startsWith(pair[2]) ||
        !/^(?:我们)?各付各的$/u.test(agreement) ||
        extra.length)
        return;
    const theirs = quantity.exec(other.slice(pair[2].length).replace(/^只?(买|订|要|点)了/u, ''));
    if (!theirs || !label(theirs[3]))
        return;
    const products = prices.map((p) => price.exec(p)?.[1]);
    if (!products.length || products.some((p) => !p))
        return;
    const abbreviations = new Map();
    for (const product of products) {
        const suffix = [...pair[3]]
            .map((_, i) => pair[3].slice(i))
            .find((s) => s.length >= 2 && product.endsWith(s));
        if (!suffix)
            return;
        const short = product.slice(0, -suffix.length);
        if (!short || abbreviations.has(short))
            return;
        abbreviations.set(short, product);
    }
    const full = order
        .slice(pair[1].length + 2)
        .replace(/([\p{Script=Han}]{1,10})的(?=[、和及]|$)/gu, (raw, s) => {
        const names = [...abbreviations.keys()].filter((k) => s.endsWith(k));
        if (names.length !== 1)
            return raw;
        const k = names[0];
        return s.slice(0, -k.length) + abbreviations.get(k);
    });
    return total(query, prices.join('，'), full);
}
// Only a complete pair of records may establish the result. A repeated
// request is not another transaction. Preserve the original rows as evidence.
export function quantityAnswer(text, rows) {
    const clean = (s) => s.trim().replace(/[？?]$/u, '');
    const q = clean(text);
    const home = broughtHome.exec(q), count = countQuestion.exec(q), bill = billQuestion.exec(q);
    if ((!home && !count && !bill && !/我自己.{1,6}多少(?:钱|元)$/u.test(q)) || blocked(text))
        return;
    const evidence = rows.filter((r) => clean(r.value) !== q);
    if (evidence.length !== 2 || !evidence.every((r) => Number.isFinite(r.at)))
        return;
    evidence.sort((a, b) => a.at - b.at);
    if (evidence[0].at === evidence[1].at)
        return;
    const [first, second] = evidence.map((r, i) => i ? r.value.trim() : r.value.trim().replace(/[，,](?:店里)?免运费。?$/u, ''));
    if (blocked(first) || blocked(second))
        return;
    const result = home
        ? returned(home, first, second)
        : count
            ? remaining(count, first, second)
            : bill
                ? total(bill, first, second)
                : individualShare(q, first, second);
    if (result)
        return { ...result, evidence };
}
