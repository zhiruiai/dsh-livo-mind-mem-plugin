import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
// An event roster can identify the person in an item-return rule. Require
// complete fields on both sides. A participant or a similar event isn't enough.
const question = /^([\p{Script=Han}]{2,12}?)(?:那天|当天)?(?:结束后|结束时|结束以后|后|那天|当天)[，,]?([\p{Script=Han}]{2,12}?)(?:应该|需要|应当|应|该|要)?(?:归还给|还给|交给|交还给)谁$/u;
const assignment = /^(?:(?:我们组|我们|本组)?(?:借出(?:去)?|外借|发放)的)?([\p{Script=Han}]{2,12})由(?:当天|当日|那天)的([\p{Script=Han}]{2,8}?)(?:负责)?(?:收回|回收|收取|接收)[。.]?$/u;
const returnPlan = /^(?:撤回|撤销|取消)?(?:(?:我们组|我们|本组)?(?:借出(?:去)?|外借|发放)的)?([\p{Script=Han}]{2,12}?)的?(?:归还|回收|收回|交还)(?:安排|规则|计划)/u;
const roster = /^(?:(更正(?:一下)?[，,：:]|撤回|撤销|取消)\s*)?([\p{Script=Han}]{2,12}?)(?:那天|当天|当日)的(.+?)[。.]?$/u;
const appointment = /^([\p{Script=Han}]{2,8}?)(?:已经|现已|已)?(?:(?:由|从)[\p{Script=Han}·]{2,4}(?=改|换))?(是|改为由?|改成|换为|换成|改由)([\p{Script=Han}·]{2,4}?)(?:来?(?:担任|负责|接任))?$/u;
const vacancy = /^([\p{Script=Han}]{2,8}?)(?:安排|任命)?(?:已经|现已|已)?(?:换人|取消|撤回|撤销|作废|有变|失效|待定|空缺|(?:不再是|不是)[\p{Script=Han}·]{2,4})了?$/u;
const changed = /不再|不是|已换|换人|改由|改成|改为|换成|换为|取消|撤回|撤销|作废|更正|有变|失效/u;
const uncertain = /[我你他她它们谁吗或与和及说问]|待定|不详|未知|未定|另有|可能|自己|别人|对方|临时|暂时|不确定|待确认|另选|空缺|尚未|还没|未确认|也许|好像/u;
// The host can retain a user's earlier question as an observation. Its verb
// ("还给" or "交给") is not an update. Never discard an entire utterance
// merely because it ends in a question: its first sentence may revoke a rule.
function isDutyLookup(source) {
    if (changed.test(source) || /不|别|停用|作罢|禁止|除外|取代|改交/u.test(source))
        return false;
    const q = source
        .trim()
        .replace(/[?？。]$/u, '')
        .replace(/^(?:请问|还记得|你还记得)[，,]?\s*/u, '');
    return (question.test(q) ||
        /^[\p{Script=Han}]{2,12}(?:那天|当天|当日)的[\p{Script=Han}]{2,8}是(?:谁|哪位)$/u.test(q));
}
// A plain roster entry cannot override a different holder. Only an explicit
// change starts a new period, and a vacancy needs a strictly later appointment.
function currentHolder(entries) {
    const resets = entries.filter((entry) => entry.reset);
    if (entries.length > 1 && resets.length && entries.some(({ row }) => !Number.isFinite(row.at)))
        return;
    const since = Math.max(...resets.map(({ row }) => row.at ?? 0));
    const vacant = resets.some(({ row, person }) => !person && row.at === since);
    let current;
    for (const entry of entries) {
        const at = entry.row.at ?? 0;
        if (at < since || !entry.person)
            continue;
        if ((vacant && at === since) || (current && current.person !== entry.person))
            return;
        if (!current || at > (current.row.at ?? 0))
            current = entry;
    }
    return current;
}
export function eventDuty(q, rows) {
    const request = question.exec(q);
    if (!request)
        return;
    const [, event, item] = request;
    let rule;
    let role;
    for (const row of rows) {
        if (!row.value.includes(item))
            continue;
        const match = assignment.exec(row.value);
        if (match?.[1] !== item)
            continue;
        if (role && role !== match[2])
            return [{ row, withdrawn: true }];
        role = match[2];
        if (!rule || (row.at ?? 0) > (rule.at ?? 0))
            rule = row;
    }
    if (!rule || !role || uncertain.test(role) || role === item)
        return;
    const entries = [];
    for (const row of rows) {
        const source = row.value;
        if (isDutyLookup(source))
            continue;
        if (source.includes(item)) {
            const plan = returnPlan.exec(source);
            if ((!plan || plan[1] === item) &&
                (changed.test(source) ||
                    (!assignment.test(source) && /交给|归还给|还给|交还给|收取|回收|收回|接收/u.test(source))))
                return [{ row, withdrawn: true }];
        }
        if (!source.includes(event) || !source.includes(role))
            continue;
        const match = roster.exec(source);
        if (!match)
            return [{ row, withdrawn: true }];
        if (![event, '做' + event, '参加' + event, '办' + event].includes(match[2]))
            continue;
        const [, prefix, , body] = match;
        if (prefix && !prefix.startsWith('更正')) {
            if (body.replace(/(?:安排|任命)$/u, '') === role)
                entries.push({ row, reset: true });
            else if (body.startsWith(role))
                return [{ row, withdrawn: true }];
            continue;
        }
        const clauses = body.split(/[，,]/u);
        if (clauses.length > 2)
            return [{ row, withdrawn: true }];
        for (const clause of clauses) {
            const removed = vacancy.exec(clause);
            if (removed) {
                if (removed[1] === role)
                    entries.push({ row, reset: true });
                continue;
            }
            const named = appointment.exec(clause);
            if (!named)
                return [{ row, withdrawn: true }];
            if (named[1] !== role)
                continue;
            const person = named[3];
            if (uncertain.test(person) || changed.test(person) || [event, role, item].includes(person))
                return [{ row, withdrawn: true }];
            entries.push({ row, person, reset: !!prefix || named[2] !== '是' });
        }
    }
    if (!entries.length)
        return;
    const holder = currentHolder(entries);
    if (!holder?.person)
        return [{ row: entries[0].row, withdrawn: true }];
    const path = [rule, holder.row];
    if (path.some(({ value }) => sensitiveBoundaryInput(value) || parseBoundaries(value).length))
        return;
    return path.map((row) => ({ row, answer: holder.person }));
}
