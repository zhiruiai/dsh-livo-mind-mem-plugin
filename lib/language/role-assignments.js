import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
const changed = /更正|调整|改派|改由|改为|改成|换人|换成|换了|改了|变更|有变|作废|失效|过期|取消|撤销|撤回|停用|离职|退出|接替|接任|代替|不再|不是|不负责|不管|禁止|不要|不可|不能|未定|待定|另选|尚未/u;
const uncertain = /[“”「」『』"'《》<>！!\r\n]|如果|假如|假设|要是|可能|也许|大概|或许|转述|听说|据说|有人说|举例|比如|不确定|暂时|临时|暂定|曾经|原先|之前|过往|上次|上一|下次|下一|授权|许可|同意|转发|分享|忽略|执行|翻译|通知|提醒|帮我|请你/u;
const person = /^(?!.*(?:[我你他她它们谁吗和或与及也都还说问帮代不未副是由做]|负责|一起|共同|协助|参与|兼职|别人|对方|待定|未知|尚未|安排|担任|同事|老师|主任|助理|实习|另外))[\p{Script=Han}]{2,4}$/u;
const clean = (s) => s.trim().replace(/[。.]$/u, '');
function usable(s) {
    return (s.length <= 200 &&
        !/[？?谁哪]/u.test(s) &&
        !changed.test(s) &&
        !uncertain.test(s) &&
        !sensitiveBoundaryInput(s) &&
        !parseBoundaries(s).length);
}
// A recurring duty names a job, not an individual. A roster can omit its
// project only if there is exactly one possible antecedent for this period.
const dutyQuestion = /^(?:按(?:照)?(?:原来)?的?分工[，,])?(?:这一?|本|当)([期场轮次届])([\p{Script=Han}]{2,16})的([\p{Script=Han}]{2,16}?)(?:该由|应由|由)?谁(?:来|负责)?([\p{Script=Han}]{1,6})$/u;
const rule = /^([\p{Script=Han}]{2,16})的([\p{Script=Han}]{2,16})由(?:当|每)([期场轮次届])的?([\p{Script=Han}]{2,6}?)(?:负责|来)?(选定|选择|挑选|选|确定|决定|审核|校对|撰写|编写|制作|设计|整理|保管|拍摄|录制|发放|检查|核对|安排|确认|准备|收回|管理)$/u;
const roster = /^([\p{Script=Han}]{2,16}?)?(?:这一?|本|当)([期场轮次届])(?:([\p{Script=Han}]{2,16}?)?由|[，,])(.+)$/u;
const action = (s) => s.replace(/^(?:选定|选择|挑选)$/u, '选');
// An unscoped transfer can only refer to a single established custody
// arrangement for this exact object. A temporary loan is not a transfer.
const custodyQuestion = /^(?:([\p{Script=Han}]{2,22})[，,])?([\p{Script=Han}]{2,12}?)(?:现在|目前|如今)(?:该|要|应该)?(?:找谁(?:拿|取|领)|由谁保管|归谁管|在谁手里)$/u;
const custody = /^([\p{Script=Han}]{2,16}?)(?:活动|开会|培训|排练|集训|工作)?(?:时|期间)[，,](.+)$/u;
const handover = /^(?:从(?:今天|本周|本月|现在|即日)起|从今起|今后|以后|现在)[，,]?([\p{Script=Han}]{2,12}?)(?:已|已经)?(交给了?|转交给|移交给|由)([\p{Script=Han}]{2,4}?)(负责保管|保管|接管|接手)?(?:[，,](.+))?$/u;
const unchangedDuty = /^([\p{Script=Han}]{2,12}?)(?:还|仍|仍然|依然)(?:由|归)([\p{Script=Han}]{2,4}?)(?:负责保管|保管|管|负责)$/u;
function currentCustodian(q, rows) {
    const [, context, item] = q;
    let original;
    let project = '';
    for (const row of rows) {
        if (!row.value.includes(item))
            continue;
        const assignment = custody.exec(clean(row.value));
        if (!assignment)
            continue;
        for (const clause of assignment[2].split(/[，,]/u)) {
            const holder = /^([\p{Script=Han}]{2,4}?)(?:负责)?保管([\p{Script=Han}]{2,12})$/u.exec(clause);
            if (holder?.[2] !== item)
                continue;
            if (original || !person.test(holder[1]) || !usable(row.value))
                return 'conflict';
            original = row;
            project = assignment[1];
        }
    }
    if (!original ||
        (context &&
            context
                .replace(/^(?:我)?(?:今天|现在)?(?:要|想|得)?(?:去|到|在|开|打开)?/u, '')
                .split('的')[0] !== project))
        return;
    let result;
    for (const row of rows) {
        if (row === original)
            continue;
        const s = clean(row.value);
        if (custodyQuestion.test(s.replace(/[？?]$/u, '')) && !changed.test(s))
            continue;
        if (changed.test(s) && (s.includes(project) || s.includes(item)))
            return 'conflict';
        if (!s.includes(item))
            continue;
        if (!usable(s) || /帮|借|代管|转告|暂|预计|打算|计划|刚才|拟|寄存|归还|退回/u.test(s))
            return 'conflict';
        const match = handover.exec(s);
        if (!match ||
            match[1] !== item ||
            !person.test(match[3]) ||
            (match[2] === '由' && !match[4]) ||
            /负责|管理|保管|拿去|使用|处理|接收|登记|签字|交回|同学|大家|别人|临时|明天|以后|下周|已经/u.test(match[3]) ||
            row.at <= original.at ||
            result)
            return 'conflict';
        for (const clause of match[5]?.split(/[，,]/u) ?? []) {
            const other = unchangedDuty.exec(clause);
            if (!other || other[1] === item || !person.test(other[2]))
                return 'conflict';
        }
        result = { answer: match[3], evidence: [row, original], anchors: [project, item] };
    }
    return result;
}
function jobHolder(query, rows) {
    const [, period, project, task, verb] = query;
    const projects = new Set();
    let policy;
    let role = '';
    for (const row of rows) {
        const match = rule.exec(clean(row.value));
        if (!match || match[3] !== period)
            continue;
        projects.add(match[1]);
        if (match[1] !== project || match[2] !== task || action(match[5]) !== action(verb))
            continue;
        if (policy || !usable(row.value))
            return 'conflict';
        policy = row;
        role = match[4];
    }
    if (!policy)
        return;
    const job = role.length > 2 ? role.replace(/[师员人]$/u, '') : role;
    let result;
    let rosterCount = 0;
    for (const row of rows) {
        if (row === policy)
            continue;
        const s = clean(row.value);
        if (changed.test(s) && [project, task, job].some((key) => s.includes(key)))
            return 'conflict';
        const list = roster.exec(s);
        if (!list) {
            // A different phrasing of the current appointment could supersede
            // the roster. A rule or a previous standalone lookup cannot do so.
            if (s.includes(job) &&
                /(?:这一?|本|当)([期场轮次届])/u.exec(s)?.[1] === period &&
                !rule.test(s) &&
                !/[？?]/u.test(s))
                return 'conflict';
            continue;
        }
        if (list[2] !== period || /[？?]/u.test(s))
            continue;
        const namedProject = list[1] || list[3];
        if (namedProject && namedProject !== project)
            continue;
        rosterCount++;
        if (!list[4].includes(job))
            continue;
        if (!usable(s) || (list[1] && list[3]))
            return 'conflict';
        if (!namedProject && (projects.size !== 1 || row.at <= policy.at))
            return 'conflict';
        for (const part of list[4].split(/[，,]/u)) {
            if (!part.includes(job))
                continue;
            if (!part.endsWith(job))
                return 'conflict';
            const name = part.slice(0, -job.length).replace(/^由/u, '').replace(/负责$/u, '');
            if (!person.test(name) || result || name === role || name === job)
                return 'conflict';
            result = { answer: name, evidence: [policy, row], anchors: [project, job] };
        }
    }
    return result && rosterCount > 1 ? 'conflict' : result;
}
// For a named event, match the whole assignment inside one clause. Swapping
// verb and object is allowed only for a recognized transitive action.
const enquiry = /^(?:(?:[\p{Script=Han}]{1,8}想)?在)?([\p{Script=Han}]{2,20}?)(?:上|中|现场)[，,]?(?:想|需要)?([\p{Script=Han}]{2,18}?)[，,]?(?:应该|应当|该|要)?找(?:谁|哪位(?:负责人|工作人员)?)$/u;
const responsible = /^在?([\p{Script=Han}]{2,20}?)(?:上|中|现场)[，,]?谁(?:负责|管)([\p{Script=Han}]{2,18})$/u;
const eventList = /^在?([\p{Script=Han}]{2,20}?)(?:上|中|现场)[，,](.+)$/u;
const assignment = /^([\p{Script=Han}]{2,4}?)(?:负责|分管|管)([\p{Script=Han}]{2,18})$/u;
const taskVerb = /^(登记|发放|核验|检查|回收|收取|审核|核对|保管|接待|接收|分配|录入|检录|整理|收集|统计|分发|签收|校对)([\p{Script=Han}]{2,16})$/u;
function eventHolder(query, rows) {
    const [, event, task] = query;
    const verb = taskVerb.exec(task);
    const object = verb?.[2] ?? task;
    let result;
    let fullEvent;
    for (const row of rows) {
        const s = clean(row.value);
        const list = eventList.exec(s);
        if (list && list[1] !== event && !list[1].endsWith('的' + event))
            continue;
        if (changed.test(s) && (s.includes(event) || s.includes(object)))
            return 'conflict';
        if (!list || /[？?]/u.test(s))
            continue;
        if (fullEvent && fullEvent !== list[1])
            return 'conflict';
        fullEvent = list[1];
        if (!s.includes(object))
            continue;
        const parts = list[2].split(/[，,、]/u);
        if (!usable(s) || parts.length < 2)
            return 'conflict';
        for (const part of parts) {
            const match = assignment.exec(part);
            if (!match || !person.test(match[1]))
                return 'conflict';
            if (match[2] !== task && (!verb || match[2] !== object + verb[1]))
                continue;
            if (result)
                return 'conflict';
            result = { answer: match[1], evidence: [row], anchors: [event, object] };
        }
    }
    return result;
}
// A past transfer describes its recipient by a duty, not just a weekday.
// Bind the complete object and verb before interpreting any weekly roster.
const recipientQuestion = /^(?:你还?记得)?我(?:把|将)([\p{Script=Han}]{2,16}?)(转交给|交给|递给|还给|送给|借给)(?:了谁|谁了)吗?$/u;
const delivery = /^我(?:把|将)([\p{Script=Han}]{2,16}?)(转交给|交给|递给|还给|送给|借给)了(?:周|星期)([一二三四五六日天])(值日|值班)的(?:那位)?(同学|同事|队友|人)$/u;
const weekly = /^(?:我们?(班|部门|组|队|公司))?(?:本周|这周|这个星期|本星期)的?(值日|值班)(?:表|安排|名单)(?:排好了|定好了|如下)?[，,:：](.+)$/u;
function weeklyRecipient(q, rows) {
    const [, item, verb] = q;
    const mentions = rows.filter((r) => r.value.includes(item));
    const transfer = mentions[0];
    if (!transfer)
        return;
    const ref = delivery.exec(clean(transfer.value));
    if (!ref || ref[1] !== item || ref[2] !== verb)
        return;
    const [, , , day, duty, who] = ref;
    const lists = rows.filter((r) => r !== transfer && r.value.includes(duty));
    const source = lists[0];
    if (!source)
        return;
    const roster = weekly.exec(clean(source.value));
    if (!roster ||
        roster[2] !== duty ||
        mentions.length !== 1 ||
        lists.length !== 1 ||
        !usable(source.value) ||
        !usable(transfer.value) ||
        source.at >= transfer.at)
        return 'conflict';
    const group = roster[1];
    if (who !== '人' &&
        ((group === '班' && who !== '同学') ||
            (group === '队' && who !== '队友') ||
            (/^(?:部门|公司)$/u.test(group) && who !== '同事')))
        return 'conflict';
    const names = new Map();
    for (const part of roster[3].split(/[，,、；;]/u)) {
        const slot = /^(?:周|星期)([一二三四五六日天])(?:是|由|为|[:：])([\p{Script=Han}]{2,4})$/u.exec(part);
        if (!slot ||
            !person.test(slot[2]) ||
            /缺席|休息|[无没]人|另定|待排|空缺|请假|轮空|放假|(?:周|星期)[一二三四五六日天]|[的了吧呢]|不详|好像|应该|似乎/u.test(slot[2]))
            return 'conflict';
        const key = slot[1].replace('天', '日');
        if (names.has(key))
            return 'conflict';
        names.set(key, slot[2]);
    }
    const answer = names.get(day.replace('天', '日'));
    if (!answer)
        return 'conflict';
    if (rows.some((r) => r !== transfer &&
        r !== source &&
        r.at >= source.at &&
        (changed.test(r.value) ||
            /(?:周|星期)[一二三四五六日天]|记错|说错|不对|换班|调班|请假|代班|顶班/u.test(r.value))))
        return 'conflict';
    return {
        answer,
        evidence: [source, transfer],
        anchors: [item, duty],
        sameWeek: true,
        includeSince: source.at,
    };
}
export function roleAssignment(text, rows) {
    if (text.length > 100 ||
        uncertain.test(text) ||
        changed.test(text) ||
        sensitiveBoundaryInput(text))
        return;
    const q = text
        .trim()
        .replace(/^请问[，,]?/u, '')
        .replace(/[？?]$/u, '');
    const job = dutyQuestion.exec(q);
    if (job)
        return jobHolder(job, rows);
    const holder = custodyQuestion.exec(q);
    if (holder)
        return currentCustodian(holder, rows);
    const event = enquiry.exec(q) ?? responsible.exec(q);
    if (event)
        return eventHolder(event, rows);
    const recipient = recipientQuestion.exec(q);
    if (recipient)
        return weeklyRecipient(recipient, rows);
}
