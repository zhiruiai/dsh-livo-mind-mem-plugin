import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
// An event roster can identify the person in an item-return rule. Require
// complete fields on both sides. A participant or a similar event isn't enough.
const question = /^([\p{Script=Han}]{2,12}?)(?:那天|当天)?(?:结束后|结束时|结束以后|后|那天|当天)[，,]?([\p{Script=Han}]{2,12}?)(?:应当|应|该|要)?(?:归还给|还给|交给|交还给)谁$/u;
const assignment = /^(?:(?:我们组|我们|本组)?(?:借出(?:去)?|外借|发放)的)?([\p{Script=Han}]{2,12})由(?:当天|当日|那天)的([\p{Script=Han}]{2,8}?)(?:负责)?(?:收回|回收|收取|接收)[。.]?$/u;
const roster = /^([\p{Script=Han}]{2,12}?)(?:那天|当天|当日)的([\p{Script=Han}]{2,8}?)是([\p{Script=Han}·]{2,4})(?:[，,]([\p{Script=Han}]{2,8})是[\p{Script=Han}·]{2,4})?[。.]?$/u;
const changed = /不再|不是|已换|换人|改由|改成|改为|取消|撤回|撤销|作废|更正|有变|失效/u;
const uncertain = /[我你他她它们谁吗或与和及说问]|待定|不详|未知|未定|另有|可能|自己|别人|对方|临时|暂时|不确定/u;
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
        rule = row;
    }
    if (!rule || !role || uncertain.test(role) || role === item)
        return;
    let person;
    let witness;
    for (const row of rows) {
        const source = row.value;
        const relevantEvent = source.includes(event) && source.includes(role);
        if ((relevantEvent || source.includes(item)) && changed.test(source))
            return [{ row, withdrawn: true }];
        if (source.includes(item) &&
            /交给|归还给|还给|交还给|收取|回收|收回|接收/u.test(source) &&
            !assignment.test(source))
            return [{ row, withdrawn: true }];
        if (!relevantEvent)
            continue;
        const match = roster.exec(source);
        if (!match ||
            ![event, '做' + event, '参加' + event, '办' + event].includes(match[1]) ||
            match[2] !== role ||
            match[4] === role ||
            uncertain.test(match[3]) ||
            match[3] === role ||
            match[3] === item ||
            (person && person !== match[3]))
            return [{ row, withdrawn: true }];
        person = match[3];
        witness = row;
    }
    if (!person || !witness)
        return;
    const path = [rule, witness];
    if (path.some(({ value }) => sensitiveBoundaryInput(value) || parseBoundaries(value).length))
        return;
    return path.map((row) => ({ row, answer: person }));
}
