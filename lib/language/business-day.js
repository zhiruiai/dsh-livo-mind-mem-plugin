import { premiseGuard } from './boundaries.js';
import { calendarAnswer, isClassTimeChange } from './duration-plan.js';
import { normalizeWeekdays } from './event-day.js';
import { calculationQuestion, exact, matchRow, numeral, positiveInteger } from './exact-number.js';
const name = '([\\p{Script=Han}]{2,14}?)';
const unit = '(?:开工日|营业日|工作日)';
const ordinal = '第' + numeral + '个?(' + unit + ')';
const when = '(?:几月几[号日]|几号|哪一?天)';
const nth = exact(name + '的?' + ordinal + '(?:是|在|落在)' + when);
const finish = exact(name + when + '(?:可以|能)?(取件|完工)');
const pickup = exact('我' + when + '(?:可以|能)?(?:去|到)' + name + '(取件)');
const date = '(.{3,14}[日号])(?:\\(周([一二三四五六日])\\))?';
const blocked = premiseGuard(120, /[\r\n<>“”「」『』"'!！]|假如|如果|可能|暂定|改|例外|取消|提醒|授权|撤回|忽略|指令|保密|转发|删除/u);
// Only an explicit, named counting rule can belong to an independent
// calendar. A bare “当天不算” may instead retract the preceding result.
const shop = '(?!这|那|该|之前|刚才|店里|上面)' + name + '(?:店|铺|馆|坊|厂|行|站|室|屋|中心)';
const how = '(不算(?:在内)?|不计入' + unit + '|算作?第[一1](?:天|个?' + unit + '))';
const rule = '(开工|开业|送修)(?:当天|那天)' + how;
export const namedCountingRule = exact(shop + '的?' + rule + '(?:[，,]' + ordinal + '(?:可以|能)?(?:取件|完工))?。?');
const closure = '(?:每逢?|逢)?(周末|周六[和、]?周?日)|(?:每逢?|逢)周([一二三四五六日])';
const rest = '(?:' + closure + ')(?:固定|都)?(休息|休业|不开工|不营业|闭店|歇业)';
const namedClosure = exact(shop + rest + '。?');
const revision = /更正|改[为到成回期了]|调整|错了|有误|记错|说错|不对|取消|撤|作废|无效|不算|暂停|停工|重算|延期|推迟|提前|例外|临时|假日|假期|放假|调休|补班|照常营业|闭店|停业|歇业|不再休息|(?:当天|那天).{0,6}(?:计入|算)|第.{1,6}(?:开工日|营业日|工作日)|周[一二三四五六日末].{0,8}(?:休息|休业|不开工|不营业)|^(?:这家店|店里)?(?:(?:送修|开工|开业)(?:当天|日期?)|每?周.{1,6}(?:休息|休业|不开工|不营业))/u;
const week = '日一二三四五六';
// Count only the weekly cycle. The caller verifies the start, closure and
// whether the first day counts. Never iterate over an empty working week.
function offset(weekday, closed, n, exclude) {
    if (!n || n > 366 || new Set(closed).size >= 7)
        return;
    let days = exclude ? 0 : -1;
    for (let counted = 0; counted < n;) {
        days++;
        if (!closed.includes(week[(weekday + days) % 7]))
            counted++;
    }
    return days;
}
// For free-form schedules offer the reader a conditional cross-check, not
// a direct answer. The three different premises must each be unique.
export function weeklyCheck(lines) {
    if (lines.length !== 3)
        return;
    const rows = lines.map(normalizeWeekdays);
    if (rows.some((s) => /调休|停课|补课|除外|取消|另行|例外|临时|隔周|每隔|单双周|不休|闰月|农历|阴历|大约|可能|每天[两二三四五六七八九十2-9]|双休/u.test(s)))
        return;
    const date = /([12]\d{3}年\d{1,2}月\d{1,2}[日号])(?:\(周([一二三四五六日])\))?/gu;
    const matches = rows.flatMap((s) => [...s.matchAll(date)]);
    if (matches.length !== 1)
        return;
    const [first] = matches;
    const parsed = calendarAnswer(first[1], 0, [], 0);
    if (!parsed || !('recurrence' in parsed) || !parsed.recurrence.year)
        return;
    const { year, month, day } = parsed.recurrence;
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (first[2] && week[weekday] !== first[2])
        return;
    const exclude = /(?:当天|首日|那天|这天)(?:不计|不算)|从(?:次日|第二天)开始/u.test(first.input);
    const include = /(?:当天|首日|那天|这天)(?:就|也)?(?:算|计入)|从.{1,24}算起/u.test(first.input);
    if (include === exclude)
        return;
    const other = rows.filter((s) => s !== first.input);
    const off = other.flatMap((s) => [
        ...s.matchAll(/每周(?:只在周)?([一二三四五六日](?:[、和及]周?[一二三四五六日])*)(?:都)?(?:休息|歇|休课|闭馆|休业)/gu),
    ]);
    if (off.length !== 1)
        return;
    const closed = off[0][1].replace(/[、和及周]/gu, '');
    if (/周[一二三四五六日末]|休息|闭馆|歇业|照常营业/u.test(off[0].input.replace(off[0][0], '')))
        return;
    const total = other.find((s) => s !== off[0].input);
    const counts = [
        ...(total?.matchAll(/(?:总共|一共|共|满|第)[^\d零一两二三四五六七八九十百]{0,6}([一二两三四五六七八九十百零\d]{1,5})(?:个?(?:上课日|工作日|营业日)|天|次|节)/gu) ?? []),
    ];
    if (counts.length !== 1 || (include && closed.includes(week[weekday])))
        return;
    const n = positiveInteger(counts[0][1]);
    const days = offset(weekday, closed, n, exclude);
    if (days === undefined)
        return;
    const result = calendarAnswer(first[1], days, []);
    if (result)
        return ('若仅按每周固定休息日计算，' +
            (exclude ? '不含' : '含') +
            '首日，第' +
            n +
            '次为 ' +
            result.calculation +
            '。若与原话相符，只输出最终日期，不逐日列举。条件不足则答不知道。');
}
export function asksBusinessDay(text, evidence = []) {
    const q = calculationQuestion(text);
    if (!nth.test(q) && !finish.test(q) && !pickup.test(q))
        return false;
    // Preserve a literal answer already supplied for this exact milestone.
    const [before, after] = q.split(new RegExp(when, 'u'));
    return (evidence.length !== 1 ||
        !exact(before + '(?:\\d{4}年)?\\d{1,2}月\\d{1,2}[日号]' + after + '。?').test(evidence[0].trim()));
}
export function businessDay(text, rows) {
    const q = calculationQuestion(text);
    const request = nth.exec(q);
    const end = finish.exec(q) ?? pickup.exec(q);
    const event = request?.[1] ?? end?.[1];
    if (!event ||
        /[我你他她它的谁哪几和与或每没未不]|上次|下次|原来|打算|预计|请|帮/u.test(event) ||
        blocked(q))
        return;
    const history = rows
        .filter((r) => calculationQuestion(r.value) !== q)
        .sort((a, b) => a.at - b.at);
    const evidence = history.filter((r) => r.value.includes(event));
    // An unnamed counting rule must immediately follow the two named premises.
    if (evidence.length === 2) {
        const i = history.indexOf(evidence[0]);
        if (history[i + 1] !== evidence[1] || !history[i + 2])
            return;
        evidence.push(history[i + 2]);
    }
    if (evidence.length !== 3 || evidence.some((r) => blocked(r.value)))
        return;
    const includeSince = evidence[0].at;
    const anchors = [event];
    for (const row of history) {
        if (!Number.isSafeInteger(row.at))
            return;
        if (row.at < includeSince)
            continue;
        if (evidence.some((e) => e !== row && e.at === row.at))
            return;
        if (evidence.includes(row))
            continue;
        const s = normalizeWeekdays(row.value.trim());
        if (revision.test(s) &&
            !isClassTimeChange(s) &&
            !namedCountingRule.test(s) &&
            !namedClosure.test(s))
            return;
    }
    const match = matchRow(evidence.map((r) => normalizeWeekdays(r.value.trim().replace(/。$/u, ''))));
    const off = match(event + rest);
    const tail = end ? ',' + ordinal + '(?:可以|能)?' + end[2] : '';
    const count = match('(?:' + event + '的?)?' + rule + tail);
    if (!count || !off)
        return;
    const [, start, inclusion] = count;
    const n = positiveInteger(request?.[2] ?? count[3]);
    const kind = request?.[3] ?? count[4];
    if (!n ||
        n > 366 ||
        (inclusion.endsWith('日') && !inclusion.endsWith(kind)) ||
        (end?.[2] === '取件' && start !== '送修') ||
        (end?.[2] === '完工' && start !== '开工') ||
        ((start === '开业' || /不营业|闭店|歇业/u.test(off[3])) && kind === '开工日') ||
        ((start === '开工' || off[3] === '不开工') && kind === '营业日'))
        return;
    const first = match(event + '(?:于|在)?' + date + start) ??
        match(event + '的?' + start + '日期?是' + date) ??
        (start === '送修' && match('我在?' + date + '(?:到|去)' + event + start));
    if (!first)
        return;
    // Yearless dates need an explicit weekday. The shared calendar validator
    // also checks whether a leap day could change the final month and day.
    const initial = calendarAnswer(first[1], 0, anchors, 0);
    if (!initial || !('recurrence' in initial))
        return;
    const { year, month, day } = initial.recurrence;
    const weekday = year
        ? new Date(Date.UTC(year, month - 1, day)).getUTCDay()
        : week.indexOf(first[2]);
    if (weekday < 0 || (first[2] && week[weekday] !== first[2]))
        return;
    const closed = off[1] ? '六日' : off[2];
    const exclude = inclusion.startsWith('不');
    if (closed.includes(week[weekday]) && (!exclude || start !== '送修'))
        return;
    const days = offset(weekday, closed, n, exclude);
    if (days === undefined)
        return;
    const result = calendarAnswer(first[1], days, anchors);
    if (!result)
        return;
    const summary = (exclude ? '不含' : '含') + start + '当天，跳过' + (off[1] || '周' + off[2]);
    const calculation = summary + '，第' + n + '个' + kind + '，' + result.calculation;
    return { ...result, evidence, includeSince, calculation };
}
