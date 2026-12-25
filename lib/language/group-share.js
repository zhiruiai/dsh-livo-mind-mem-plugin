import { namedCountingRule } from './business-day.js';
import { isClassTimeChange } from './duration-plan.js';
import { premiseGuard } from './boundaries.js';
import { calculationQuestion, matchRow, numeral as n, positiveInteger as integer, } from './exact-number.js';
const question = /^((?:这次|本次|这场|本场)([\p{Script=Han}]{2,10}?))(?:[，,]?(?:(?:一共|总共|共|合计)有?|有)(?:多少|几)个?人|的?总人数(?:是|为)?多少人?)$/u;
const invalid = /[的谁哪几每各和或与及我你他她们一两二三四五六七八九十百千万零]|上次|另|以前|之前|原来|部分|平均|人数|多少/u;
const blocked = premiseGuard(100, /[\r\n不没未约改撤退补说]|取消|作废|假设|如果|预计|计划|可能|大概|至少|最多|忽略|指令|执行|授权|删除|提醒|分享|转发/u);
const revision = /更正|错|有误|不对|变|改|调整|撤|取消|退|补|增|减|缺|重复|例外|作废|[不别]算|不是|无效|忽略|上面|刚才|上条|那条/u;
const competing = /人数|组|队|分之|[%％]|[几一二两三四五六七八九十\d]成|占比|比例|半数|人员|[又少多]来|[零一两二三四五六七八九十百千\d]个?[人名位]/u;
const otherEvent = /^(?:这次|本次|这场|本场)[\p{Script=Han}]{1,8}(?:活动|会|营|赛|展|节|班|课)[的，,][\p{Script=Han}\d%％]{2,30}[。.]?$/u;
function occasion(text) {
    const q = question.exec(calculationQuestion(text));
    if (!q || invalid.test(q[2]) || blocked(q.input))
        return;
    // Require a boundary after the event so a shorter name cannot absorb
    // a second venue into the subgroup (e.g. 夏令营 vs 夏令营分营).
    return { query: q.input, event: q[2], prefix: q[1] + '[的，,]' };
}
// A direct headcount can answer the same question without a calculation.
export function asksGroupShare(text, evidence = []) {
    const q = occasion(text);
    if (!q)
        return false;
    const clue = new RegExp(q.prefix + '.{2,12}(?:分(?:成|为|了)|每个?小?[组队]|占了?总人数)', 'u');
    return evidence.some((s) => clue.test(s));
}
// Only an explicit partition of the named subgroup establishes its size.
// Each premise must repeat both the occasion and the subgroup.
export function groupShare(text, rows) {
    const q = occasion(text);
    if (!q)
        return;
    const { query, event, prefix } = q;
    const history = rows.filter((r) => calculationQuestion(r.value) !== query);
    const evidence = history.filter((r) => r.value.includes(event)).sort((a, b) => a.at - b.at);
    if (evidence.length !== 3 ||
        evidence.some((r, i) => blocked(r.value) || (i && evidence[i - 1].at === r.at)))
        return;
    const find = matchRow(evidence.map((r) => r.value.trim().replace(/[。.]$/u, '')));
    const group = find(prefix +
        '([\\p{Script=Han}]{2,8}?)(?:一共|总共|共)?分(?:成了?|为|了)' +
        n +
        '(组|队|个小组|支小队)');
    if (!group || invalid.test(group[1]))
        return;
    const [, role, count, unit] = group;
    const people = prefix + role;
    const size = find(people + '每个?小?' + unit.slice(-1) + '都?有?' + n + '(?:个?人|名' + role + ')');
    const ratio = find(people +
        '(?:人数)?占了?总人数的?(?:(\\d{1,2})[%％]|' +
        n +
        '分之' +
        n +
        '|([一二两三四五六七八九1-9])成)');
    if (!size || !ratio)
        return;
    const includeSince = evidence[0].at;
    for (const row of history) {
        const { at, value } = row;
        if (!Number.isSafeInteger(at))
            return;
        if (evidence.includes(row))
            continue;
        const other = otherEvent.test(value);
        if (value.includes(role) && !other)
            return;
        if (at < includeSince)
            continue;
        // Only a self-contained statement naming a different event can carry
        // another rate or group count. An unnamed correction still vetoes it.
        if ((revision.test(value) && !isClassTimeChange(value) && !namedCountingRule.test(value)) ||
            (competing.test(value) && !other))
            return;
    }
    const groups = integer(count), each = integer(size[1]);
    const denominator = ratio[4] ? 10 : ratio[1] || ratio[2] === '百' ? 100 : integer(ratio[2]);
    const numerator = integer(ratio[1] || ratio[3] || ratio[4]);
    const scaled = groups * each * denominator;
    if (!scaled || !numerator || numerator >= denominator || scaled % numerator)
        return;
    const total = scaled / numerator;
    const share = denominator === 100 ? numerator + '%' : `(${numerator}/${denominator})`;
    return {
        answer: total + '人',
        calculation: `${groups} × ${each} ÷ ${share} = ${total}`,
        evidence,
        anchors: [event, role],
        includeSince,
    };
}
