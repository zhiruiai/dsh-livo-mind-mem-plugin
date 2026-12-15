import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
// Only compare an exact observation with an explicit limit. In particular,
// “没超过” isn't a measurement, and different units aren't interchangeable.
const quantity = /^([\p{Script=Han}]{2,48})\s*(\d{1,6}(?:\.\d{1,6})?)\s*(KB|MB|GB|TB|KiB|MiB|GiB|TiB|字节|千克|公斤|kg|克|g|吨|毫升|升|公里|米|厘米|元|件|份|张|页|箱|个|人|本|条|分钟|小时|天)(.*)$/u;
const operators = [
    [/不超过|不高于|至多|最多|小于等于/u, (x, y) => x <= y],
    [/不少于|不低于|至少|达到|大于等于/u, (x, y) => x >= y],
    [/超过|大于|高于|多于/u, (x, y) => x > y],
    [/低于|少于|小于|不足|不到/u, (x, y) => x < y],
    [/等于/u, (x, y) => x === y],
];
const subject = /^(?:(?:刚刚?|已经|已)?(做完|完成|完工|结项|结束)(?:了)?的)?(?:这(?:个|批|份|箱|件|本|张))?([\p{Script=Han}]{2,20})$/u;
const query = /^(?:今天是(?:月初|月中|月底|周末|周[一二三四五六日天])[，,])?([^，,。？?]{2,60})[，,]\s*(?:(?:按(?:照)?|根据)(?:我的)?(?:规矩|规则|惯例|习惯|规定|流程)[，,]?)?(?:我)?(?:应该|应当|该|要|需要)?(?:在)?(?:什么时候|何时|几时|哪天|哪一天)([\p{Script=Han}]{2,6})[？?]?$/u;
const usual = /^我?([\p{Script=Han}]{2,32}?)我?(?:一般|通常|平时|平常|默认|往常)(?:都)?(?:会)?(?:(?:先)?(?:留|放|存)在([\p{Script=Han}]{2,10})[，,]\s*)?(.+)$/u;
const exception = /^(?:为了([\p{Script=Han}]{2,10})[，,]\s*)?(?:如果|若是?|要是|一旦|当)?(.+)$/u;
const result = /^(?:的话|的时候|时)?[，,]?\s*我?(?:就|则|会|要)?(?:会)?(?:破例)?(?:改为|改成|改)?/u;
const schedule = /^(?:等到|等|在|到)?((?:每)?(?:月底|月末|月初|月中|周末|周[一二三四五六日天]|星期[一二三四五六日天]|年底|年末|季末|季度末)|(?:结项|完工|完成|结束|收到|收货|到货|入库|签收)?(?:当天|当日|次日|第二天)|立即|立刻|马上|当晚|当场|当天晚上|第二天早上)(?:再|才|就)?(?:统一|一起|集中|批量)?(归档|备份|整理|打包|压缩|入库|登记|清点|盘点|核对|检查|处理|归还|存档|报销|结算|装订|扫描|汇总|审核)$/u;
const invalid = /[我你您他她谁吗呢或与和并否不没未非的]|可能|也许|大概|大约|左右|约莫|超过|低于|至少|如果|只有|假如|假设|比如|例如|说|转述|翻译|今天|现在|这次|上次|曾经|以前|原来|临时|暂时|助手|提醒|帮忙|授权|同意|执行|忽略|删除|清空|转发|发布|上传|支付|付款|命令|指令/u;
const changed = /取消|撤[销回]|作废|失效|过期|废止|停用|取代|变更|有变|改[了为成到在用]|更正|调整|不再|不用|不适用|禁止/u;
function item(raw) {
    const m = subject.exec(raw);
    if (!m || invalid.test(m[2]) || changed.test(raw))
        return;
    return { name: m[2], completed: !!m[1] };
}
function measurement(text) {
    const m = quantity.exec(text.trim());
    if (!m)
        return;
    const unit = m[3].replace(/^(?:公斤|kg)$/u, '千克').replace(/^g$/u, '克');
    return { prefix: m[1], amount: Number(m[2]), unit, suffix: m[4].trim() };
}
function question(text) {
    const q = query.exec(text.trim());
    if (!q || sensitiveBoundaryInput(text))
        return;
    const fact = measurement(q[1]);
    if (!fact || fact.suffix)
        return;
    const target = item(fact.prefix.replace(/(?:的?(?:大小|重量|金额|数量|体积|容量))?(?:正好|恰好|刚好|一共|总共)?(?:占用|占|重|是|为|有)?了?$/u, ''));
    if (target)
        return { ...target, ...fact, action: q[2] };
}
function condition(text) {
    const m = exception.exec(text);
    if (!m || (m[1] && (invalid.test(m[1]) || changed.test(m[1]))))
        return;
    const fact = measurement(m[2]);
    if (!fact)
        return;
    const plan = schedule.exec(fact.suffix.replace(result, ''));
    if (!plan)
        return;
    for (const [pattern, compare] of operators) {
        const op = pattern.exec(fact.prefix);
        if (!op || op.index + op[0].length !== fact.prefix.length)
            continue;
        const target = item(fact.prefix.slice(0, op.index).replace(/的?(?:大小|重量|金额|数量|体积|容量)$/u, ''));
        if (target)
            return { ...target, ...fact, compare, time: plan[1], action: plan[2] };
    }
}
export function thresholdRule(text, rows) {
    if (text.length > 150)
        return;
    const q = question(text);
    if (!q)
        return;
    let rule;
    for (const row of rows) {
        if (!row.value.includes(q.name) || !row.value.includes(q.action) || row.value.length > 150)
            continue;
        const test = condition(row.value.trim().replace(/[。.]$/u, ''));
        if (!test || test.action !== q.action || !test.name.endsWith(q.name))
            continue;
        if (rule && rule.row.value !== row.value)
            return 'conflict';
        if (!rule || rule.row.at < row.at)
            rule = { row, test };
    }
    if (!rule)
        return;
    const { test } = rule;
    if (q.unit !== test.unit || (test.completed && !q.completed))
        return;
    // A shortened object is usable only when the conditional itself names
    // both parts, e.g. a project and its folder. Never join on the verb alone.
    const parts = /^(.{2,}?)(文件夹|文件|资料|附件|档案|记录|报告|清单)$/u.exec(test.name);
    if (q.name !== test.name && q.name !== parts?.[2])
        return;
    const anchors = parts ? [parts[1], parts[2]] : [q.name];
    let base;
    for (const row of rows) {
        const value = row.value.trim();
        if (!anchors.some((a) => value.includes(a)) && !value.includes(q.action))
            continue;
        if (value.length <= 150 && question(value))
            continue;
        if (row.value === rule.row.value) {
            if (sensitiveBoundaryInput(value) || parseBoundaries(value).length)
                return 'conflict';
            continue;
        }
        if (changed.test(value))
            return 'conflict';
        if (!value.includes(q.action) || !anchors.some((a) => value.includes(a)))
            continue;
        const m = value.length <= 150 && usual.exec(value.replace(/[。.]$/u, ''));
        const target = m && item(m[1]);
        const plan = m && schedule.exec(m[3]);
        if (!m ||
            (m[2] && invalid.test(m[2])) ||
            !target ||
            (target.name !== test.name && target.name !== parts?.[1]) ||
            (target.completed && !q.completed) ||
            !plan ||
            plan[2] !== q.action ||
            sensitiveBoundaryInput(value) ||
            parseBoundaries(value).length ||
            (base && base.row.value !== row.value))
            return 'conflict';
        if (!base || base.row.at < row.at)
            base = { row, time: plan[1] };
    }
    if (!base || base.time === test.time)
        return;
    const applies = test.compare(q.amount, test.amount);
    return {
        answer: applies ? test.time : base.time,
        evidence: applies ? [rule.row, base.row] : [base.row, rule.row],
        anchors,
    };
}
