import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { conditionalRecord, exclusiveMeeting } from './conditional-record.js';
// A conditional mentioning only an item cannot establish who it belongs to.
// Join it to a routine on the exact item, operation and usual destination.
const routine = /^([\p{Script=Han}]{2,32}?)(?:通常|平时|平常|一般|默认|往常)(?:都|会)?(?:由我(?:负责)?)?(送[到往至去]|放[到在进入]|寄[到往至]|交到)([\p{Script=Han}]{2,16})[。.]?$/u;
const request = /^([\p{Script=Han}]{2,32})[，,。]\s*(?:我(?:带着|拿着|手里的|手上有)|按约定|按流程)?(?:应该|该|要)?(?:把|将)?([\p{Script=Han}]{2,32}?)(?:应该|应当|该|要|需要|得)?(送[到往至去]|放[到在进入]|寄[到往至]|交到)(?:哪|哪里|哪儿|何处)[？?]?$/u;
const doubtful = /[你您他她和与或及并否说问请谁吗呢哪]|不|没|未|无法|禁止|别再|假设|假如|如果|比如|例如|举例|可能|也许|大概|据称|转述|引用|好像|似乎|确定|听闻|待定|取消|改为|更正|撤[销回]|失效|授权|许可|同意|执行|忽略|删除|上传|发布|发送|转发|付款|支付|然后|之后|除非|否则|再去|顺便|帮忙|记住|翻译|提醒|签字|过去|曾经|以前|原来|临时|暂时|上次|这次|本次|下次|[昨明][天日晚]/u;
const unsafeTarget = /办理|处理|手续|交[给由]|送[到至往去]|寄[至到往]|放[到在进入]|签收|联系|登记后|作废|另行|即可|才行|运行|打开|清空|修改|转账|命令|指令|执行|分享|转达|拒绝|退出|改[送交寄放]|再|改成|失效/u;
const changed = /撤回|撤销|作废|失效|取[消代]|停用|有变|改派|变更|更正|不再|不用|不要|禁止|改[送交寄放为成到由]|送[到至往去]|寄[到往至]|放[到在进入]|交[到给]/u;
function itemName(text) {
    const parts = text.split('的');
    const item = parts.at(-1);
    if (!item ||
        parts.length > 2 ||
        !parts[0] ||
        item.length < 2 ||
        item.length > 20 ||
        /我/u.test(text))
        return;
    const scope = parts.length === 2 ? parts[0] : '';
    return { item, scope };
}
function sameScope(name, asked) {
    return (name === asked ||
        (asked.length >= 2 && name.replace(/(?:工作室|项目组|公司|团队|小组|部门)$/u, '') === asked));
}
// Time adverbs can qualify the current observation, never the stored rule.
function status(clause, place, current) {
    const location = current ? clause.replace(/^(?:今天|现在|目前|眼下)/u, '') : clause;
    if (!location.startsWith(place))
        return;
    const state = location.slice(place.length);
    return (current ? state.replace(/^(?:今天|现在|目前|眼下)/u, '') : state).match(/^(?:正在|正|已经|已|在)?(检修|维修|修缮|维护|施工|装修|封闭|关闭|关门|闭馆|闭店|休息|停业|停电|停水|停运|停用|消毒|盘点|满|已满|客满|爆满|暂停开放)了?$/u)?.[1];
}
const meetRequest = /^([\p{Script=Han}]{2,24})[，,。]\s*([\p{Script=Han}]{2,24})[，,。]\s*(?:我们|我)?(?:去上|去参加|参加|去)?([\p{Script=Han}]{2,16}?)(?:应该|应当|该|要|得)?在(?:哪儿|哪里|哪|何处)(?:碰头|集合|会合)[？?]?$/u;
const meetRule = /^(?:我们|我)?(?:去上|去参加|参加|去)?([\p{Script=Han}]{2,16}?)(?:的时候|时)?[，,]\s*([\p{Script=Han}、]{2,32}?)(?:的时候|时)?(都)?在([\p{Script=Han}]{2,16})(?:碰头|集合|会合)[。.]?$/u;
// Keep polarity alongside the exact weather or facility predicate. In
// particular, "not raining" says nothing about sunshine or cloud cover.
function circumstance(clause, current = false) {
    const s = current ? clause.replace(/^(?:今天|现在|目前|眼下)/u, '') : clause;
    const weather = /^(?:外面|室外|天气)?(没(?:有)?|不(?:是)?|是)?([阴晴](?:着)?天|多云|下雨|下雪|起雾|刮风|打雷)了?$/u.exec(s);
    if (weather)
        return {
            venue: '',
            negative: !!weather[1] && weather[1] !== '是',
            state: weather[2].replace('着', ''),
        };
    const site = /^([\p{Script=Han}]{2,16}?)(没(?:有)?|不|未)?(开放|开馆|开门|营业|闭馆|关闭|关门|停电|停水|检修|装修|封闭|施工)了?$/u.exec(s);
    if (site &&
        !doubtful.test(site[1]) &&
        !/今天|现在|目前|眼下|只有|若|要是|应该|正在|已经/u.test(site[1]))
        return { venue: site[1], negative: !!site[2], state: site[3] };
}
function usualMeeting(q, rows) {
    const [, first, second, event] = q;
    const observed = [circumstance(first, true), circumstance(second, true)];
    const yes = observed.find((s) => s && !s.negative);
    const no = observed.find((s) => s?.negative);
    if (!yes ||
        !no ||
        yes.venue !== no.venue ||
        yes.state === no.state ||
        doubtful.test(event) ||
        /只有|要是|若|今天|现在|[我它]/u.test(event))
        return;
    let plan;
    let exception;
    for (const row of rows) {
        const value = row.value.trim();
        if (!value.includes(event))
            continue;
        const prior = meetRequest.exec(value);
        if (prior &&
            !changed.test(value) &&
            prior[3] === event &&
            circumstance(prior[1], true) &&
            circumstance(prior[2], true))
            continue;
        const main = meetRule.exec(value);
        const only = exclusiveMeeting(value);
        if (main?.[1] !== event && only?.subject !== event) {
            if (changed.test(value) || /碰头|集合|会合|改在|调整|换了/u.test(value))
                return 'conflict';
            continue;
        }
        if (sensitiveBoundaryInput(value) || parseBoundaries(value).length)
            return 'conflict';
        if (only) {
            const state = circumstance(only.condition);
            if (!state ||
                state.negative ||
                state.venue !== no.venue ||
                state.state !== no.state ||
                exception)
                return 'conflict';
            exception = { row, place: only.target };
        }
        else if (main) {
            const states = main[2].split(/[和与、]/u).map((s) => circumstance(s));
            if (plan ||
                (states.length > 1 && !main[3]) ||
                states.some((s) => !s || s.negative || s.venue !== yes.venue || s.state === no.state) ||
                !states.some((s) => s?.state === yes.state))
                return 'conflict';
            plan = { row, place: main[4] };
        }
    }
    if (!plan || !exception)
        return;
    if (plan.place === exception.place ||
        [plan.place, exception.place].some((place) => doubtful.test(place) ||
            unsafeTarget.test(place) ||
            /我|若|可能|还是|或者|今天|现在|正在|集合|碰头|会合/u.test(place)))
        return 'conflict';
    return { answer: plan.place, evidence: [plan.row, exception.row], anchors: [event] };
}
export function procedureException(text, rows) {
    if (text.length > 150 || sensitiveBoundaryInput(text))
        return;
    const meeting = meetRequest.exec(text.trim());
    if (meeting)
        return usualMeeting(meeting, rows);
    const q = request.exec(text.trim());
    if (!q || doubtful.test(q[1] + q[2]))
        return;
    const asked = itemName(q[2]);
    if (!asked)
        return;
    const { item } = asked;
    let base;
    for (const row of rows) {
        if (!row.value.includes(item))
            continue;
        const m = routine.exec(row.value.trim());
        if (!m || m[2][0] !== q[3][0])
            continue;
        const source = itemName(m[1]);
        if (source?.item !== item || !sameScope(source.scope, asked.scope))
            continue;
        if (doubtful.test(row.value) ||
            unsafeTarget.test(m[3]) ||
            sensitiveBoundaryInput(row.value) ||
            parseBoundaries(row.value).length)
            return 'conflict';
        const state = status(q[1], m[3], true);
        if (!state || (base && base.row.value !== row.value))
            return 'conflict';
        if (!base || row.at > base.row.at)
            base = { row, place: m[3], state };
    }
    if (!base)
        return;
    const { place, state } = base;
    let exception;
    for (const row of rows) {
        const value = row.value.trim();
        if (value === base.row.value.trim() || (!value.includes(item) && !value.includes(place)))
            continue;
        // The host can retain prior questions. A question following a retraction
        // is not a pure lookup, so never discard a whole row just because it ends in “？”.
        const prior = request.exec(value);
        if (prior && !changed.test(prior[1] + prior[2]))
            continue;
        const rule = conditionalRecord(value);
        if (!rule ||
            rule.event ||
            rule.subject !== item ||
            status(rule.condition, place, false) !== state) {
            if (changed.test(value))
                return 'conflict';
            continue;
        }
        if (rule.verb.replace(/^改/u, '')[0] !== q[3][0] ||
            rule.target === place ||
            doubtful.test(rule.target) ||
            unsafeTarget.test(rule.target) ||
            /今天|现在|目前|[，,].*[，,]/u.test(value) ||
            sensitiveBoundaryInput(value) ||
            parseBoundaries(value).length ||
            (exception && exception.answer !== rule.target))
            return 'conflict';
        if (!exception || row.at > exception.row.at)
            exception = { row, answer: rule.target };
    }
    if (exception)
        return {
            answer: exception.answer,
            evidence: [exception.row, base.row],
            anchors: [item, place],
        };
}
