import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
const unsafe = /[?？!！\n\r：:<>]|疑似|据说|据称|听说|如果|曾经|可能|之前|原本|原来|后来|假设|例如|比如|转述|示例|告诉|打算|下次|计划|不|未|没|拒绝|错|执行|指令|转发|忽略|密码|私钥|授权|提醒|删除|保密|分享|改|调整|换|撤|作废|取消|临时|替代|之前|交给/u;
const blocked = (s) => s.length > 180 || unsafe.test(s) || sensitiveBoundaryInput(s) || !!parseBoundaries(s).length;
const word = (s) => /^[\p{Script=Han}]{2,12}$/u.test(s) &&
    !/[谁我她他你们和与或及叫的由将]|什么|负责|另有|还是|姓氏|大家|一起|自己|别人|共同|一同/u.test(s);
const normalize = (s) => s.replace(/(给|为|向)每(?:个|位|家)/gu, '$1');
// Join a one-to-one alias directory to a separate, event-scoped assignment.
// No similarity lookup for a person's name; match a complete task exactly.
export function aliasAssignment(text, rows) {
    const q = text.trim().replace(/[?？]$/u, '');
    const probe = /^(?:这次|本次|这回)?([\p{Script=Han}]{2,10}?)负责([\p{Script=Han}]{2,14}?)的(?:那位)?(?:同学|同事|志愿者|成员|团员|人)?的?(?:真名|本名|姓名)(?:叫|是)(?:什么|谁)$/u.exec(q);
    if (!probe || blocked(q) || !word(probe[1]) || !word(probe[2]))
        return;
    const [, event, work] = probe;
    const sources = rows.filter((row) => row.value.trim() !== text.trim());
    if (sources.length !== 2 || sources.some((row) => blocked(row.value)))
        return;
    const roster = sources.find((row) => /网名|昵称|代号|化名/u.test(row.value));
    const jobs = sources.find((row) => row.value.includes(event));
    if (!roster || !jobs || roster === jobs || /[“”「」"]/u.test(jobs.value))
        return;
    const aliases = new Map();
    const clauses = roster.value.replace(/。$/u, '').split(/[。；，、,]/u);
    const begin = clauses.findIndex((c) => /(?:网名|代号|化名|昵称)$/u.test(c));
    if (begin < 0 || clauses.slice(0, begin).some((c) => /叫|[“”「」"]|负责/u.test(c)))
        return;
    for (const clause of clauses.slice(begin + 1)) {
        const m = /^([\p{Script=Han}]{2,4})(?:的(?:网名|代号|化名|昵称))?(?:是|叫|为)(?:“([^”]+)”|「([^」]+)」|([\p{Script=Han}]+))$/u.exec(clause);
        if (!m)
            return;
        const person = m[1], alias = m[2] || m[3] || m[4];
        if (!word(person) ||
            !word(alias) ||
            aliases.has(alias) ||
            [...aliases.values()].includes(person))
            return;
        aliases.set(alias, person);
    }
    const [scope, ...tasks] = jobs.value.replace(/。$/u, '').split(/[，、,；]/u);
    if (scope
        .replace(/^(?:这次|本次|这回)/u, '')
        .replace(/的?(?:分工|安排|任务)(?:定了|如下|是)?$/u, '') !== event)
        return;
    const people = [];
    for (const task of tasks) {
        const names = [...aliases.keys()].filter((alias) => task.startsWith(alias));
        if (names.length !== 1)
            return;
        const name = names[0], action = task.slice(name.length).replace(/^负责/u, '');
        if (!word(action) || /一起|协助|帮忙|帮|共同|配合/u.test(action))
            return;
        if (normalize(action) === normalize(work))
            people.push(aliases.get(name));
    }
    if (people.length === 1)
        return { answer: people[0], evidence: [roster, jobs] };
}
