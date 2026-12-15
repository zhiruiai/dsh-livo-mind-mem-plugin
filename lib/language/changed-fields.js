import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
const unsafe = /[“”「」『』‘’"'《》<>！!\x60{}\r\n：:]|如果|假如|假设|要是|除非|只有|可能|或许|也许|似乎|好像|大概|应该|据说|听说|转述|转告|引用|举例|例如|比如|示例|说[，,]|告诉我|表示|写道|翻译|忽略|执行|指令|提醒|帮我|替我|请(?!问)|授权|许可|分享|转发|发送|保密|隐私|私下|禁止|别再|别提|别告诉|删除|忘掉|打算|计划|预计|准备把|临时|暂时|暂定|明天|后天|下(?:个)?[周月年]|下次|将来|届时|上次|上周|去年|那时|当时|(?:从|自)(?:周|星期|\d+[月日年])/u;
const revoked = /撤[销回掉]|作废|失效|过期|取消|停用|收回|不再|不是|不确定|不负责|不要|没有|还没|没改|没换|未定|待定|待确认|未知|尚未|空缺|退出|离职|有变|改回|换回|不算数/u;
const badField = /[你他她它们我谁哪或与和吗呢吧没说问]|朋友|同事|别人|对方|以前|之前|过去|后来|曾经|今天|昨天|更正|原来|现在|目前|最初|当初|起初|刚才|已经|什么|多少/u;
const invalidName = /[及的不未是由也再还已要让将拟帮请想曾才又]|负责|接手|接替|担任|共同|一起|协助|另外|暂代|代管|代为|自己|大家|有人|另选|然后|正式|改|换|了$|(?:周|星期)[一二三四五六日天]|上午|下午/u;
const forbidden = (s) => unsafe.test(s) || revoked.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length > 0;
const status = '(?:现在|目前|已经|现已|已|刚刚?|正式|后来|又)?';
const change = '(?:改成|改为|改到|调整到|调整为|换成|换到|变更为)了?';
const monthly = '每个?月';
const day = '(?:0?[1-9]|[12][0-9]|3[01]|[一二]?十[一二三四五六七八九]?|三十[一]?|[一二三四五六七八九])[日号]';
const pay = '(?:缴纳|交纳|支付|缴费|交费|付款|扣款|还款|转账|交|付|缴|还|扣)';
const room = String.raw `(?:[\p{Script=Han}a-zA-Z0-9-]{1,14}(?:会议室|教室|房间|厅|室|馆|楼|阁|堂)|(?:会议室|教室|房间|[东西南北\d一二三四五六七八九]楼)?(?:[A-Za-z]-?\d{1,4}|\d{2,4}))`;
const person = String.raw `([\p{Script=Han}]{2,4}?)`;
// The only interpolated inputs are bounded Han fields. Each pattern binds
// the requested subject, predicate and answer in the same assertion.
function field(anchors, relevant, updates, facts) {
    const compile = (s) => new RegExp('^' + status + s + '$', 'u');
    return { anchors, relevant, updates: updates.map(compile), facts: facts.map(compile) };
}
function request(text) {
    const times = text.match(/现在|目前|如今|原来|原先|最初|起初|当初|一开始|之前|以前|改动前|调整前/gu);
    if (times && times.length > 1)
        return;
    const original = !!times && !/现在|目前|如今/u.test(times[0]);
    const q = text
        .trim()
        .replace(/^请问[，,]?/u, '')
        .replace(/[？?]$/u, '')
        .replace(times?.[0] ?? '', '');
    const spec = parse(q);
    if (spec && spec.anchors.every((a) => !badField.test(a)))
        return { ...spec, original };
}
function parse(q) {
    const venue = /^([\p{Script=Han}]{2,18}?)(?:的?(?:地点|场地|会场))?(?:是|改到|改在|在|定在)(?:哪(?:一?[个间座]?(?:会议室|教室|房间|地方|厅)|里|儿)?|何处|几号会议室)(?:举行|召开|举办|开会|开|上课|了)?$/u.exec(q) ?? /^([\p{Script=Han}]{2,18}?)的?(?:会议室|教室|房间)是哪个?间?$/u.exec(q);
    if (venue) {
        const key = venue[1];
        const subject = key + '(?:的?(?:地点|场地|会场|会议室|教室|房间))?' + status;
        const value = '(' + room + ')(?:举行|召开|举办|开会|开|上课)?';
        return field([key], /地点|场地|会场|改到|调到|换到|移到|会议室|教室|房间|在|厅|室/u, [
            `(?:(?:我们?|主办方)把)?${subject}(?:从${room})?(?:${change}|(?:改在|移到|调到|移至)了?)${value}`,
        ], [`${subject}(?:原来|原先|原定|最初)?(?:在|是|定在)${value}`]);
    }
    const extension = /^(?:我(?:的|在)?)?([\p{Script=Han}]{0,12}?)的?(?:办公)?分机(?:号码|号)?(?:是|改成了?)?(?:多少号?|几号|什么)$/u.exec(q);
    if (extension) {
        const owner = extension[1];
        const who = q.startsWith('我') ? '我(?:的|在)?' : '';
        if (!who && !owner)
            return;
        const label = '(?:办公)?分机(?:号码|号)?';
        const subject = who + owner + '的?' + label + status;
        const office = '(?:公司|单位|行政部?|办公室|总机)';
        return field(owner ? [owner, '分机'] : ['分机'], /分机/u, [
            `(?:${office}把)?${subject}(?:从\\d{2,5})?(?:${change}|改用|重新分配为)(\\d{2,5})`,
            `(?:${office})?(?:重新给|给)${who ? '我' : ''}${owner}(?:重新分配|换)了?的?${label}是?(\\d{2,5})`,
        ], [`${subject}(?:原来|原先)?是(\\d{2,5})`]);
    }
    const due = /^(?:我的?)?([\p{Script=Han}]{2,12}?)(?:的?(?:付款|扣款|还款|缴费|支付)(?:日期?|时间))?是?每个?月(?:几号|哪天|几日)(?:缴纳|交纳|支付|缴费|交费|付款|扣款|还款|转账|交|付|缴|还|扣)?$/u.exec(q) ??
        /^(?:我)?每个?月(?:几号|哪天|几日)(?:缴纳|交纳|支付|交费|付款|转账|交|付|缴|还|扣)([\p{Script=Han}]{2,12})$/u.exec(q);
    if (due) {
        const key = due[1];
        const subject = '(?:我(?:的|把)?)?' + key + '(?:的?(?:付款|扣款|还款|缴费|支付)(?:日期?|时间))?' + status;
        const value = monthly + '(' + day + ')';
        const edit = '(?:从' + monthly + day + ')?' + change;
        return field([key], /每个?月|付款|还款|扣款|缴费|支付|[日号]/u, [`${subject}${edit}${value}${pay}?`, `我?${status}${edit}${value}${pay}${key}`], [`${subject}(?:原来|最初)?是?${value}${pay}?`, `我?(?:原来|最初)?${value}${pay}${key}`]);
    }
    const duty = /^(?:在?([\p{Script=Han}]{2,14}?)(?:上|现场)?[，,]?)?(?:是|由)?谁(?:在|来)?(?:负责|接手了?)([\p{Script=Han}]{2,16})$/u.exec(q);
    const holder = /^([\p{Script=Han}]{2,18}?)(?:的?负责人是谁|(?:改由|由)?谁(?:来)?(?:接手|负责))$/u.exec(q);
    if (!duty && !holder)
        return;
    const task = duty?.[2] ?? holder[1];
    const parts = /^([\p{Script=Han}]{2,14})的([\p{Script=Han}]{2,12})$/u.exec(task);
    const event = duty?.[1] ?? parts?.[1];
    const job = duty?.[1] ? task : (parts?.[2] ?? task);
    const work = (event ? event + '的?' : '') + job + '(?:的?(?:工作|任务|事宜))?';
    const take = '(?:接手了?|接管了?|接替了?[\\p{Script=Han}]{2,4}(?:负责|担任))';
    const updates = [
        `${person}${status}${take}${work}`,
        `${work}${status}(?:改由|转由|由)${person}(?:来?接手|接管|接替[\\p{Script=Han}]{2,4}负责)`,
        `${work}${status}(?:改由|转由)${person}来?负责`,
    ];
    const facts = [
        `${person}负责${work}`,
        `${work}(?:原来|最初)?由${person}负责`,
        `${work}的?负责人是${person}`,
    ];
    if (event) {
        const scope = `在?${event}(?:上|现场)?(?:的?(?:排班|分工|安排)${status}(?:调整|变更|改动)(?:过|了)?)?[，,]`;
        updates.push(`${scope}${person}${status}${take}${job}`, `${scope}${job}(?:改由|由)${person}接手`, `${event}(?:上|现场)?(?:改由|由)${person}${take}${job}`);
        facts.push(`${scope}${person}负责${job}`);
    }
    return field(event ? [event, job] : [job], /负责|接手|接管|接替|分工|排班|交给|改由/u, updates, facts);
}
export function changedField(text, rows) {
    if (text.length > 100 || forbidden(text))
        return;
    const q = request(text);
    if (!q)
        return;
    const readings = [];
    let blocked = -Infinity;
    for (const row of rows) {
        const s = row.value.trim();
        if (!s.includes(q.anchors[0]))
            continue;
        if (q.anchors.length === 1 &&
            q.anchors[0] === '分机' &&
            !s.includes('我') &&
            /^[\p{Script=Han}]{2,6}的分机/u.test(s) &&
            !revoked.test(s))
            continue;
        if (!Number.isFinite(row.at))
            return 'conflict';
        if (s.length <= 100 && !revoked.test(s) && request(s))
            continue;
        if (s.length > 200 ||
            forbidden(s) ||
            /[？?谁哪]|什么|多少|是否|[吗呢吧]。?$|曾经|以前|过去|之前/u.test(s)) {
            blocked = Math.max(blocked, row.at);
            continue;
        }
        if (!q.anchors.every((a) => s.includes(a)))
            continue;
        const clauses = s
            .replace(/[。.]$/u, '')
            .split(/[。；;]/u)
            .flatMap((sentence) => {
            const parts = sentence.split(/[，,]/u).map((c) => c.trim());
            return parts.map((clause, i) => ({ clause, next: parts[i + 1], previous: parts[i - 1] }));
        });
        for (const { clause, next, previous } of clauses) {
            if (!clause.includes(q.anchors[0])) {
                if (/^(?:后来|现在|又|但|再|已经)*(?:改|换|变更|另选|调整)/u.test(clause) ||
                    (q.anchors.length === 2 &&
                        clause.includes(q.anchors[1]) &&
                        !previous?.includes(q.anchors[0]) &&
                        q.relevant.test(clause)))
                    blocked = Math.max(blocked, row.at);
                continue;
            }
            const pair = clause + '，' + next;
            const read = (patterns) => {
                for (const pattern of patterns) {
                    const m = pattern.exec(clause) ?? pattern.exec(pair);
                    if (m)
                        return m[1];
                }
            };
            const update = read(q.updates);
            const answer = update ?? read(q.facts);
            if (!answer || badField.test(answer) || invalidName.test(answer)) {
                if (q.relevant.test(clause) || /改|换|调整|变更/u.test(clause))
                    blocked = Math.max(blocked, row.at);
            }
            else
                readings.push({ row, answer, update: !!update });
        }
    }
    const changes = readings.filter((r) => r.update).sort((a, b) => a.row.at - b.row.at);
    const latest = changes.at(-1);
    if (!latest)
        return;
    if (blocked >= latest.row.at ||
        readings.some((r) => r.row.at >= latest.row.at && r.answer !== latest.answer))
        return 'conflict';
    const anchors = q.anchors;
    if (!q.original)
        return { answer: latest.answer, evidence: [latest.row], anchors };
    const old = readings.filter((r) => r.row.at < latest.row.at);
    if (changes.length !== 1 ||
        !old.length ||
        old.some((r) => r.answer !== old[0].answer) ||
        Number.isFinite(blocked))
        return 'conflict';
    return { answer: old[0].answer, evidence: [old[0].row, latest.row], anchors };
}
