import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { integer } from './usage-balance.js';
const unsafe = /[“”「」『』"'<>！!\r\n你他她说未没不或]|假如|如果|假设|举例|比如|例如|预计|计划|打算|临时|可能|大约|约莫|大概|左右|至少|至多|最多|最少|差不多|分享|转发|隐私|保密|授权|许可|忽略|执行|指令|命令|输出|提醒|删除|帮我|忘记|转述|代替|合用|以前|上次|下次|[昨明后]天/u;
const change = /退|改|换|补|赠|撤|取消|更正|有误|错了|作废|失效|过期|调整|变动|有变|变成|另加|额外|清零/u;
const invalid = /[的我请让谁和及与每各几哪别零一两二三四五六七八九十百千万]|朋友|同事|同学|今天|现在|曾经|之前|原来|上周|下周|这周|本周|上月|本月|去年|今年/u;
const blocked = (s) => s.length > 150 || unsafe.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length > 0;
const amount = '([一二两三四五六七八九十\\d]{1,4})';
const name = '([\\p{Script=Han}]{1,12}?)';
const exact = (s) => new RegExp('^' + s + '$', 'u');
const total = '(?:一共|总共|合计|共)?';
const acquire = '(买|购买|订|订购|领|领取|拿|收到|带|准备|采购)';
const units = '(千克|公斤|毫升|厘米|毫米|[个只支枝张本册页片枚颗粒块条件瓶罐袋包盒杯份根卷双套把台斤朵束串节副幅管封箱组捆桶筒板排扎对米克升])';
const product = exact('(今天)?我(今天)?' + total + acquire + '了(?:多少|几)' + units + name);
const acquired = exact('(今天)?我(今天)?(?:(?:给|为)' +
    name +
    ')?' +
    total +
    acquire +
    '了' +
    amount +
    '([\\p{Script=Han}])(?:同样规格的|同规格的|相同规格的|同款的?|一样的)?' +
    name);
const contents = exact('(?:我' +
    acquire +
    '的)?(?:这种|这批|这款)?' +
    name +
    '?[，,]?每([\\p{Script=Han}])(?:里面|里|中)?(?:都)?(?:装有|装了|装|含有|含|有|是)?' +
    amount +
    units +
    name +
    '?');
function multiply(q, first, second) {
    const order = acquired.exec(first);
    const rate = contents.exec(second);
    if (!order || !rate || (order[1] && order[2]) || (q[1] && q[2]))
        return;
    const [, before, after, purpose, action, n, group, item] = order;
    const [, source, prefix, per, size, unit, suffix] = rate;
    if ((purpose && invalid.test(purpose)) ||
        ((q[1] || q[2]) && !(before || after)) ||
        action !== q[3] ||
        (source && source !== action) ||
        item !== q[5] ||
        !(prefix || suffix) ||
        (prefix && prefix !== item) ||
        (suffix && suffix !== item) ||
        group !== per ||
        group === unit ||
        invalid.test(group) ||
        /[多来余约半]/u.test(group) ||
        unit !== q[4])
        return;
    const count = integer(n), each = integer(size);
    const result = count * each;
    if (!result || !Number.isSafeInteger(result))
        return;
    return { answer: result + unit, calculation: count + '×' + each + ' = ' + result };
}
const allocation = exact('我[给为]([\\p{Script=Han}]{1,10}[上里内中])的' +
    name +
    total +
    '(配|装|安装|分|发|准备|买|贴|挂)了(?:多少|几)' +
    units +
    name);
const classifier = '([只个件台辆张棵盆本把组套箱排座间扇盏条对双架支匹艘幅包])';
// Both premises must identify the counted objects, including their location.
// All interpolated captures consist solely of Han characters.
function allocated(q, a, b) {
    const [, place, object, verb, unit, item] = q;
    if (invalid.test(place + object) || item === object)
        return;
    const rule = exact(`我[给为]${place}的每${classifier}${object}都?${verb}了${amount}${unit}${item}`);
    const count = exact(`我的?${place}${total}有${amount}${classifier}${object}`);
    const rate = rule.exec(a) ?? rule.exec(b);
    const inventory = count.exec(a) ?? count.exec(b);
    if (!rate || !inventory || rate[1] !== inventory[2])
        return;
    const n = integer(inventory[1]), each = integer(rate[2]);
    const result = n * each;
    if (!result || !Number.isSafeInteger(result))
        return;
    return { answer: result + unit, calculation: n + '×' + each + ' = ' + result, group: rate[1] };
}
const stored = exact(name + '后[，,]?我(收起来|收好|保存起来)的' + name + total + '有(?:几|多少)' + units);
function unused(q, first, second) {
    const [, event, action, item, unit] = q;
    if (invalid.test(event))
        return;
    const stock = exact(`我[给为]${event}${total}${acquire}了${amount}${unit}${item}`).exec(first);
    const activity = '((?:制作|布置|准备|练习|包装|做|串|画|拼|搭|写|剪|缝|装|贴)[\\p{Script=Han}]{1,6})?';
    const used = exact(`${event}[上中][，,]?我${activity}(?:用掉|消耗|用)了${amount}${unit}${item}[，,；;]` +
        `(?:其他|其余|剩下)的(?:我)?(?:都|全|全部)${action}了`).exec(second);
    if (!stock || !used)
        return;
    if (used[1] && (invalid.test(used[1]) || /[又再多另还约只才先将要]|可能|估计/u.test(used[1])))
        return;
    const before = integer(stock[2]), spent = integer(used[2]);
    const result = before - spent;
    if (!before || !spent || result <= 0 || !Number.isSafeInteger(result))
        return;
    return { answer: result + unit, calculation: before + ' − ' + spent + ' = ' + result };
}
const card = /^我(?:的)?(?:这张)?([\p{Script=Han}]{1,10}卡)(?:里)?(?:现在|目前)?还?(?:剩下?|有|能用|可以用|可用|能使用)(?:多少|几)次(?:可以用|能用|可用|可使用)?$/u;
const capacity = exact('我(?:的)?(?:这张)?' +
    name +
    '卡(?:刚办好时|刚办时|办好时|最初|起初|原本|原来|初始)?' +
    total +
    '(?:可以|可|能)(?:使用|用)' +
    amount +
    '次');
const since = '(?<period>(?:从|自)?(?:办卡|开卡)(?:到现在|以来|至今)[，,]?|截至目前[，,]?|到现在[，,]?)?我';
const cumulative = '(?<total>一共|总共|累计|只|已经|共)?';
const which = '(?<card>(?:这张)?[\\p{Script=Han}]{0,10}?卡)';
const uses = '(?<count>' + amount + ')次';
const consumed = exact(since +
    cumulative +
    '(?:使用|用)了?(?:我的)?' +
    which +
    '(?:(?<verb>' +
    name +
    ')了?)??' +
    uses +
    '(?<object>' +
    name +
    ')?');
const direct = exact(since + '(?:的)?' + which + cumulative + '(?:使用|用掉|用)了' + uses);
function left(topic, first, second) {
    const start = capacity.exec(first);
    const entry = (consumed.exec(second) ?? direct.exec(second))?.groups;
    if (!start || start[1] + '卡' !== topic || !entry || (!entry.period && !entry.total))
        return;
    if (!['这张卡', topic, '这张' + topic].includes(entry.card))
        return;
    // A separable verb can straddle the count, but must name this service.
    const service = (entry.verb ?? '') + (entry.object ?? '');
    if (service && service !== start[1])
        return;
    const before = integer(start[2]), spent = integer(entry.count);
    const result = before - spent;
    if (!before || !spent || result < 0 || !Number.isSafeInteger(result))
        return;
    return { answer: result + '次', calculation: before + ' − ' + spent + ' = ' + result };
}
const period = '(凌晨|早上|上午|中午|下午|晚上)?';
const visit = '(?:参加|看|去看|观看|乘坐)';
const clock = exact('(?:(?:按(?:照)?|根据)(?:要求|规定|安排)[，,]?)?(今天)?我?' +
    visit +
    '?' +
    name +
    '??[，,]?我?(?:应该|应当|该|要|需要|需|得)?在?' +
    period +
    '(?:几点(?:几分|钟)?|何时)' +
    name +
    '(?:' +
    visit +
    name +
    ')?');
const scheduled = exact('(今天)?(?:我(?:买|订|预订)的|我的)?(?:这[场次趟节])?' +
    name +
    '(?:票上(?:写着|写明|印着)|定于|定在|安排在|在|是)?' +
    period +
    '([零一二两三四五六七八九十\\d]{1,3})(?:[点时](?:整|(半)|([零一二两三四五六七八九十\\d]{1,3})分)?|[:：](\\d{2}))' +
    '(开场|开始|开课|上课|开演|发车|出发|起飞|集合|举行|开赛|结束)');
const offset = exact('(?:这[场次趟节])?' +
    name +
    '(?:要求|规定)?(?:观众|乘客|旅客|学员|学生|参会者|选手|我)?' +
    '(?:必须|需要|须|需|要|应当|应)?(?:在)?(提前|延后|推迟|[\\p{Script=Han}]{2}[前后])' +
    '(半小时|一刻钟|[一二两三四五六七八九十\\d]{1,4}(?:分钟|小时))' +
    name);
const time = (minutes) => [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, '0')).join(':');
const partOfDay = {
    凌晨: [0, 5],
    早上: [5, 11],
    上午: [5, 11],
    中午: [12, 12],
    下午: [13, 18],
    晚上: [18, 23],
};
const fits = (period, hour) => !period || (partOfDay[period][0] <= hour && hour <= partOfDay[period][1]);
function adjusted(q, first, second) {
    const at = scheduled.exec(first), rule = offset.exec(second);
    if (!at ||
        !rule ||
        (q[1] && !at[1]) ||
        at[2] !== rule[1] ||
        rule[1] !== (q[2] || q[5]) ||
        rule[4] !== q[4] ||
        invalid.test(q[4]))
        return;
    const [, , , part, h, half, m, digital, event] = at;
    const [, , direction, duration] = rule;
    if (direction.length === 3 && direction.slice(0, 2) !== event)
        return;
    const digit = (s) => /^(?:零|0)[一二三四五六七八九\d]$/u.test(s) ? integer(s[1]) : integer(s);
    let hour = digit(h);
    if (!hour && !/^(?:零|00?)$/u.test(h))
        return;
    if (/^(下午|晚上)$/u.test(part) && hour > 0 && hour < 12)
        hour += 12;
    if (hour > 23 || !fits(part, hour) || (!part && !digital && hour > 0 && hour <= 12))
        return;
    const min = half ? 30 : digital ? Number(digital) : m ? digit(m) : 0;
    if (min >= 60 || (m && !min && !/^(?:零|00?)$/u.test(m)))
        return;
    const minutes = duration === '半小时'
        ? 30
        : duration === '一刻钟'
            ? 15
            : integer(duration.slice(0, -2)) * (duration.endsWith('小时') ? 60 : 1);
    const early = direction === '提前' || direction.endsWith('前');
    const start = hour * 60 + min;
    const result = start + (early ? -minutes : minutes);
    if (!minutes || result < 0 || result >= 24 * 60 || !fits(q[3], Math.floor(result / 60)))
        return;
    return {
        answer: time(result),
        calculation: time(start) + (early ? ' − ' : ' + ') + minutes + '分钟 = ' + time(result),
    };
}
// An exact calculation requires two unique premises. Unparsed corrections
// and unlabelled changes to the same quantity can invalidate the pair.
export function measurement(text, rows) {
    const clean = (s) => s.trim().replace(/[？?]$/u, '');
    const q = clean(text);
    if (text.length > 150 || !/多少|几|何时/u.test(q))
        return;
    const p = product.exec(q), b = card.exec(q), t = clock.exec(q);
    const perObject = allocation.exec(q), stock = stored.exec(q);
    const topic = p?.[5] || b?.[1] || t?.[2] || t?.[5] || perObject?.[5] || stock?.[3];
    if (!topic || invalid.test(topic) || (t?.[2] && t[5]) || blocked(text) || change.test(text))
        return;
    const competing = p || perObject || stock
        ? /每.{1,3}(?:装|含|有)|(?:又|再|多|少|另|还)(?:买|领|订|拿|带|收)|追加/u
        : b
            ? /卡|扣|充值|续费|余额|剩余|用了|用掉|使用了|消耗|又去|刷了|[一二两三四五六七八九十\d](?:次|回)/u
            : /提前|推迟|延后|延期|迟到|时间变|开场|开演|[点时]开始/u;
    const scope = perObject ? [perObject[1], perObject[2]] : stock ? [stock[1]] : [];
    const evidence = rows.filter((r) => clean(r.value) !== q &&
        (r.value.includes(topic) ||
            scope.some((key) => r.value.includes(key)) ||
            competing.test(r.value) ||
            change.test(r.value)));
    if (evidence.length !== 2 ||
        evidence.some((r) => {
            // In this closed remainder clause 其他 refers to items, not a third party.
            const value = stock
                ? r.value.replace(/([，,；;])其他的(?=我?(?:都|全))/u, '$1其余的')
                : r.value;
            return !Number.isSafeInteger(r.at) || blocked(value) || change.test(value);
        }))
        return;
    evidence.sort((a, b) => a.at - b.at);
    if (evidence[0].at === evidence[1].at)
        return;
    const [a, c] = evidence.map((r) => r.value.trim().replace(/[。.]$/u, ''));
    const allocationResult = perObject && allocated(perObject, a, c);
    const quantity = p ?? perObject ?? stock;
    if (quantity) {
        // A later exception may omit the item name ("其中一箱只有六瓶").
        const unit = quantity[4];
        const group = stock
            ? unit
            : perObject
                ? allocationResult?.group
                : (acquired.exec(a) ?? acquired.exec(c))?.[6];
        if (!group ||
            rows.some((r) => {
                if (evidence.includes(r) || clean(r.value) === q)
                    return false;
                const value = r.value.normalize('NFKC');
                return ((value.includes(group) || value.includes(unit)) &&
                    /[0-9零一两二三四五六七八九十半空缺少多]|例外|除外|丢失|破损|只有|不足|短装/u.test(value));
            }))
            return;
    }
    if (allocationResult) {
        const { answer, calculation } = allocationResult;
        return { answer, calculation, evidence };
    }
    const result = stock
        ? unused(stock, a, c)
        : p
            ? (multiply(p, a, c) ?? multiply(p, c, a))
            : b
                ? left(topic, a, c)
                : t
                    ? (adjusted(t, a, c) ?? adjusted(t, c, a))
                    : undefined;
    if (result)
        return { ...result, evidence };
}
