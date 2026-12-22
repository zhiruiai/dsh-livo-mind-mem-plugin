import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
const unsafe = /[?？!！\n\r：:<>]|疑似|据说|据称|听说|如果|曾经|可能|之前|原本|原来|后来|假设|例如|比如|转述|示例|告诉|打算|下次|计划|不|未|没|拒绝|错|执行|指令|转发|忽略|密码|私钥|授权|提醒|删除|保密|分享|改|调整|换|撤|作废|取消|临时|替代|之前|交给/u;
const blocked = (s) => s.length > 180 || unsafe.test(s) || sensitiveBoundaryInput(s) || !!parseBoundaries(s).length;
const word = (s) => /^[\p{Script=Han}]{2,12}$/u.test(s) &&
    !/[谁我她他你们和与或及叫的由将]|什么|负责|另有|还是|姓氏|大家|一起|自己|别人|共同|一同/u.test(s);
const normalize = (s) => s.replace(/(给|为|向)每(?:个|位|家)/gu, '$1');
const relative = /^(?:[堂表][兄弟姐妹]|哥哥|弟弟|姐姐|妹妹|爸爸|妈妈|父亲|母亲|爷爷|奶奶|外公|外婆|姥姥|姥爷|舅舅|叔叔|姑姑|小姨|丈夫|妻子|老公|老婆|儿子|女儿)$/u;
// Only a complete personal directory and an explicit responsibility can
// identify the person. Helping or being mentioned nearby is insufficient.
function familyOwner(work, rows) {
    const jobs = rows.find((r) => r.value.includes(work));
    const roster = rows.find((r) => r !== jobs);
    if (!jobs ||
        !roster ||
        !word(work) ||
        /[吗么吧呢]|也许|假如|假定|好像|上次|去年|以前|想要|暂定|据传|似乎|协助|帮忙|共同|配合|说|代替/u.test(jobs.value + roster.value))
        return;
    const parts = (row) => row.value
        .trim()
        .replace(/。$/u, '')
        .split(/[，,；;。]/u);
    const names = new Map();
    for (const part of parts(roster)) {
        const named = /^(?:我的?)?([\p{Script=Han}]{2})(?:叫做?|名叫|名字是)([\p{Script=Han}]{2,4})$/u.exec(part);
        const reverse = /^([\p{Script=Han}]{2,4})是我的?([\p{Script=Han}]{2})$/u.exec(part);
        const kin = reverse?.[2] ?? named?.[1];
        const name = reverse?.[1] ?? named?.[2];
        if (!kin ||
            !name ||
            !relative.test(kin) ||
            relative.test(name) ||
            !word(name) ||
            (!reverse && !names.size && !part.startsWith('我')) ||
            names.has(kin) ||
            [...names.values()].includes(name))
            return;
        names.set(kin, name);
    }
    let answer;
    const tasks = parts(jobs);
    if (/^我们(?:家|全家)?(?:约好|决定|商量好)[\p{Script=Han}]{2,18}$/u.test(tasks[0]) &&
        !tasks[0].includes(work))
        tasks.shift();
    for (const task of tasks) {
        const assigned = /^(?:这次|这回|本次)?我的?([\p{Script=Han}]{2})(?:主动)?(?:负责([\p{Script=Han}]{2,14})|把([\p{Script=Han}]{2,14})的事(?:情)?揽了下来)$/u.exec(task);
        const reverse = /^([\p{Script=Han}]{2,14})由我的?([\p{Script=Han}]{2})负责$/u.exec(task);
        const kin = assigned?.[1] ?? reverse?.[2];
        const action = assigned?.[2] ?? assigned?.[3] ?? reverse?.[1];
        if (!kin || !names.has(kin) || !action || !word(action))
            return;
        if (action !== work)
            continue;
        if (answer)
            return;
        answer = names.get(kin);
    }
    if (answer)
        return { answer, evidence: [roster, jobs] };
}
// Join a one-to-one alias directory to a separate, event-scoped assignment.
// No similarity lookup for a person's name; match a complete task exactly.
export function aliasAssignment(text, rows) {
    const q = text.trim().replace(/[?？]$/u, '');
    const probe = /^(?:这次|本次|这回)?([\p{Script=Han}]{2,10}?)负责([\p{Script=Han}]{2,14}?)的(?:那位)?(?:同学|同事|志愿者|成员|团员|人)?的?(?:真名|本名|姓名)(?:叫|是)(?:什么|谁)$/u.exec(q);
    const duty = /^(?:我(?:们)?家里?|家里)?(?:这次|这回|本次)?(?:是?谁来?负责([\p{Script=Han}]{2,14})|([\p{Script=Han}]{2,14}?)(?:是?由)?谁负责)$/u.exec(q);
    if ((!probe && !duty) || blocked(q))
        return;
    const sources = rows.filter((row) => row.value.trim() !== text.trim());
    if (sources.length !== 2 || sources.some((row) => blocked(row.value)))
        return;
    if (duty)
        return familyOwner(duty[1] || duty[2], sources);
    if (!probe || !word(probe[1]) || !word(probe[2]))
        return;
    const [, event, work] = probe;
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
