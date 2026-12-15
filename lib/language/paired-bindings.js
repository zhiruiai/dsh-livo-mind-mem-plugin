import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
const changed = /改|换|调整|变更|有变|更正|作废|撤[销回掉]|取消|退票|停运|失效|停用|过期|转让|转送|收回|归还|丢了|充值|充了|花了|用掉|扣了|不|没|禁止|别再|别提|别说|别告诉|删除|忘掉|保密|隐私|保留|授权|许可|同意|分享|转发|公开/u;
const uncertain = /[“”「」『』"'《》<>：:！!\r\n]|如果|假如|假设|大概|可能|也许|或许|好像|说|转述|举例|例如|比如|曾经|原先|以前|原来|暂时|临时|暂定|预计|打算|计划|待定|未知|尚未|忽略|执行|指令|提醒|帮我|翻译/u;
const unsafe = (s) => changed.test(s) ||
    uncertain.test(s) ||
    sensitiveBoundaryInput(s) ||
    parseBoundaries(s).length > 0;
const trip = /^(?:我)?(?:从([\p{Script=Han}]{2,12}?)(?:回来|返回|返程|回程)|(?:去(?!程)|前往)([\p{Script=Han}]{2,12}?)|(去程|回程|返程|来程|回来))(?:的?(?:那天|当天|时候|时))?[，,]?(?:我)?(?:应该|该|要|得|需要)?(从|去|到|在|抵达|到达)?哪[个座家]?(火车站|车站|站|码头|机场)(出发|乘车|上车|坐车|发车|坐船|登船|登机|起飞|下车|到达|抵达|下船|降落)?$/u;
const possession = /^(?:(?:刚才|刚刚|刚)?(?:查|核对)(?:下来|过|了)?[，,])?(我|[\p{Script=Han}]{2,4})的([\p{Script=Han}]{1,12}?)(?:里|上|中|的)?(?:现在|目前)?(余额(?:还有|是|为)?多少(?:钱|元)?|(?:还剩下?|还?有)多少(?:钱|元)|(?:还剩下?|还?有)?多少积分|积分(?:还有|是)?多少|(?:还剩下?|还有|还能用)(?:多少|几)次|(?:放|收|存放|放置)?在(?:哪儿?|哪里|何处))$/u;
const direction = (s) => (/^回|^返/u.test(s) ? '回程' : '去程');
function request(text) {
    const q = text
        .trim()
        .replace(/^请问[，,]?/u, '')
        .replace(/[？?]$/u, '');
    const route = trip.exec(q);
    if (route) {
        const [, from, to, leg, prep, terminal, action] = route;
        const arrival = /^(?:下车|下船|到达|抵达|降落)$/u.test(action) || /^(?:到达|抵达)$/u.test(prep);
        if (!action && !arrival && prep !== '从')
            return;
        if (arrival && prep === '从')
            return;
        return {
            owner: from ? '回程' : to ? '去程' : direction(leg),
            scope: from || to || '',
            field: arrival ? 'arrival' : 'departure',
            terminal: terminal.replace(/^(?:火)?车站$/u, '站'),
        };
    }
    const item = possession.exec(q);
    if (!item)
        return;
    const [, owner, scope, detail] = item;
    if (/[和与或及谁你他她们的]/u.test(owner) || /的|和|或|及/u.test(scope))
        return;
    const field = detail.includes('积分')
        ? 'points'
        : detail.endsWith('次')
            ? 'uses'
            : /哪|何处/u.test(detail)
                ? 'location'
                : 'money';
    return { owner, scope, field };
}
const leg = /^(?:我(?:订的|买的|的)?)?(去程|回程|返程|来程)(?:的?(?:车次|航班|班次))?(?:是|为|坐|乘坐|搭乘|订了|买了)([\p{Script=Han}A-Za-z0-9]{2,16})$/u;
const labelled = /^([\p{Script=Han}A-Za-z0-9]{1,12}?)(?:图案|花纹)?的?[那这]一?([张个件只本把份条块枚盒瓶袋支台套双款])(.+)$/u;
const recipient = /^(?:(?:我)?(?:送给|交给|分给|留给|给|归)了?(我|[\p{Script=Han}]{2,4})|是(我|[\p{Script=Han}]{2,4})的|(我|[\p{Script=Han}]{2,4}?)(?:自己)?(?:留着用|留着|拿走了|用))$/u;
function binding(s, travel) {
    if (travel) {
        const m = leg.exec(s);
        if (m)
            return { owner: direction(m[1]), key: m[2], unit: '', leg: m[1] };
        return;
    }
    const label = labelled.exec(s);
    if (!label)
        return;
    const who = recipient.exec(label[3]);
    if (!who)
        return;
    const owner = who[1] || who[2] || who[3];
    if (/[或和与及们他她你谁的]|别人|对方/u.test(owner))
        return;
    return { owner, key: label[1], unit: label[2] };
}
// Parse both clauses in full. A label shared across different object types
// or two labels assigned to the same person cannot identify a unique item.
function pair(q, parts) {
    if (parts.length < 2 || parts.length > 3)
        return;
    const heading = parts.length === 3 ? parts[0] : '';
    const a = binding(parts.at(-2), !!q.terminal);
    const b = binding(parts.at(-1), !!q.terminal);
    if (!a || !b || (a.owner !== q.owner && b.owner !== q.owner))
        return;
    if (q.terminal) {
        if (/[他她们你]|别人|朋友|同事|同学/u.test(heading))
            return;
        if (q.scope && !['去', '前往', '到'].some((p) => heading.endsWith(p + q.scope)))
            return;
    }
    else if (!heading.endsWith(q.scope) || !heading.includes('两' + a.unit))
        return;
    if (a.owner === b.owner || a.key === b.key || a.unit !== b.unit)
        return 'conflict';
    return a.owner === q.owner ? [a, b] : [b, a];
}
const remaining = /^(?:里|上|中|的)?(?:现在|目前)?(余额|积分)?(?:还剩下?|剩下?|还有|是|为|有)((?:[零〇一二三四五六七八九十百千万两]+(?:点[零一二三四五六七八九]+)?|\d+(?:\.\d+)?)(元|块钱?|积分|次))$/u;
const stored = /^(?:放|收|存放|放置)在([\p{Script=Han}A-Za-z0-9]{2,16})$/u;
const leaves = /^(?:从|在)([\p{Script=Han}A-Za-z0-9]{2,14}?)(?:发车|出发|起飞|开出|启航|开船)$/u;
const arrives = /^(?:到达|抵达|开往|终到)([\p{Script=Han}A-Za-z0-9]{2,14})$/u;
function detail(q, link, clause) {
    if (q.terminal) {
        if (!clause.startsWith(link.key))
            return;
        const pattern = q.field === 'arrival' ? arrives : leaves;
        const place = pattern.exec(clause.slice(link.key.length))?.[1];
        if (place?.endsWith(q.terminal) && !/[和或与及再经]|站到|站去|转车|前往/u.test(place))
            return place;
        return;
    }
    const label = labelled.exec(clause);
    if (!label || label[1] !== link.key || label[2] !== link.unit)
        return;
    if (q.field === 'location') {
        const place = stored.exec(label[3])?.[1];
        if (place && !/[和与及或]|然后|那里|这里|某处/u.test(place))
            return place;
        return;
    }
    const amount = remaining.exec(label[3]);
    if (!amount)
        return;
    const [, labelName, answer, unit] = amount;
    const field = unit === '积分' ? 'points' : unit === '次' ? 'uses' : 'money';
    if (labelName && (labelName === '积分' ? 'points' : 'money') !== field)
        return;
    if (field === q.field)
        return answer;
}
const clauses = (s) => s
    .trim()
    .replace(/[。.]$/u, '')
    .split(/[，,；;]/u)
    .map((p) => p.trim());
function sameTopic(q, unit, heading) {
    const topic = heading.replace(/^(?:我)?(?:刚才|刚刚|刚|已经)?(?:查询|查|核对|看)(?:了|过)?/u, '');
    if (!topic)
        return true;
    if (q.terminal)
        return /^(?:车票|船票|机票|时刻表|行程单|班次|航班)$/u.test(topic);
    const item = topic
        .replace(/^(?:这|那)?两(.)/u, (all, u) => (u === unit ? '' : all))
        .replace(/(?:的)?(?:余额|积分|剩余次数|位置)$/u, '');
    return q.scope.endsWith(item);
}
export function pairedBinding(text, rows) {
    if (text.length > 100)
        return;
    const q = request(text);
    if (!q || unsafe(text))
        return;
    let source;
    for (const row of rows) {
        if (row.value.length > 200 || !row.value.includes(q.scope))
            continue;
        const links = pair(q, clauses(row.value));
        if (!links)
            continue;
        if (source ||
            links === 'conflict' ||
            unsafe(row.value) ||
            /[？?谁哪]|。./u.test(row.value.trim()))
            return 'conflict';
        source = { row, target: links[0], other: links[1] };
    }
    if (!source)
        return;
    const { row: first, target, other } = source;
    const anchors = [q.scope || target.leg || q.owner, target.key];
    if (anchors.some((s) => s.length > 20))
        return;
    let result;
    for (const row of rows) {
        const s = row.value;
        if (row === first)
            continue;
        const named = s.includes(target.key) || s.includes(other.key);
        const abbreviated = !q.terminal && s.includes('两' + target.unit + q.scope.slice(-1));
        const related = named ||
            abbreviated ||
            s.includes(anchors[0]) ||
            (q.terminal && /去程|回程|返程|车票|行程/u.test(s));
        if (!related)
            continue;
        if (s.length > 200 || unsafe(s))
            return 'conflict';
        if (request(s))
            continue;
        if (!named) {
            if (s.includes(q.owner) || (q.terminal && /去程|回程|返程/u.test(s)))
                return 'conflict';
            continue;
        }
        // Check the other member too. Two identical prefixes or a row about a
        // different pair must never turn a substring hit into a join.
        const parts = clauses(s);
        if (result || parts.length < 2 || parts.length > 3 || /[？?谁哪]/u.test(s))
            return 'conflict';
        if (parts.length === 3 && !sameTopic(q, target.unit, parts[0]))
            return 'conflict';
        const a = parts.at(-2);
        const b = parts.at(-1);
        const answer = detail(q, other, b)
            ? detail(q, target, a)
            : detail(q, other, a)
                ? detail(q, target, b)
                : undefined;
        if (!answer)
            return 'conflict';
        result = { answer, evidence: [first, row], anchors };
    }
    return result;
}
