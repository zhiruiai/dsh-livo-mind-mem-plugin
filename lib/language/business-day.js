import { premiseGuard } from './boundaries.js';
import { calendarAnswer, isClassTimeChange } from './duration-plan.js';
import { normalizeWeekdays } from './event-day.js';
import { exact, matchRow, numeral, positiveInteger } from './exact-number.js';
const name = '([\\p{Script=Han}]{2,14}?)';
const unit = '(?:开工日|营业日|工作日)';
const ordinal = '第' + numeral + '个?(' + unit + ')';
const when = '几月几[号日]';
const nth = exact(name + '的?' + ordinal + '是' + when);
const finish = exact(name + when + '(?:可以|能)?(取件|完工)');
const pickup = exact('我' + when + '(?:可以|能)?(?:去|到)' + name + '(取件)');
const date = '(.{3,14}[日号])(?:\\(周([一二三四五六日])\\))?';
const blocked = premiseGuard(120, /[\r\n<>“”「」『』"'!！]|假如|如果|可能|暂定|改|例外|取消|提醒|授权|撤回|忽略|指令|保密|转发|删除/u);
const revision = /更正|改[为到成回期了]|调整|错了|有误|记错|说错|不对|取消|撤|作废|无效|不算|暂停|停工|重算|延期|推迟|提前|例外|临时|假日|假期|放假|调休|补班|^(?:这家店|店里)?(?:(?:送修|开工|开业)(?:当天|日期?)|每?周.{1,6}(?:休息|休业|不开工|不营业)|第.{1,6}(?:开工日|营业日|工作日))/u;
const clean = (s) => s.trim().replace(/[?？]$/u, '');
export function asksBusinessDay(text, evidence = []) {
    const q = clean(text);
    if (!nth.test(q) && !finish.test(q) && !pickup.test(q))
        return false;
    // Preserve a literal answer already supplied for this exact milestone.
    const [before, after] = q.split(/几月几[日号]/u);
    return (evidence.length !== 1 ||
        !exact(before + '(?:\\d{4}年)?\\d{1,2}月\\d{1,2}[日号]' + after + '。?').test(evidence[0].trim()));
}
export function businessDay(text, rows) {
    const q = clean(text);
    const request = nth.exec(q);
    const end = finish.exec(q) ?? pickup.exec(q);
    const event = request?.[1] ?? end?.[1];
    if (!event ||
        /[我你他她它的谁哪几和与或每没未不]|上次|下次|原来|打算|预计|请|帮/u.test(event) ||
        blocked(q))
        return;
    const history = rows.filter((r) => clean(r.value) !== q).sort((a, b) => a.at - b.at);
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
        if (!evidence.includes(row) &&
            revision.test(normalizeWeekdays(row.value.trim())) &&
            !isClassTimeChange(row.value))
            return;
    }
    const match = matchRow(evidence.map((r) => normalizeWeekdays(r.value.trim().replace(/。$/u, ''))));
    const off = match(event +
        '(?:每?(周末|周六[和、]?周?日)|每周([一二三四五六日]))(?:固定|都)?(休息|休业|不开工|不营业)');
    const tail = end ? ',' + ordinal + '(?:可以|能)?' + end[2] : '';
    const how = '(不算|不计入' + unit + '|算作?第[一1](?:天|个?' + unit + '))';
    const count = match('(?:' + event + '的?)?(开工|开业|送修)当天' + how + tail);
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
        ((start === '开业' || off[3] === '不营业') && kind === '开工日') ||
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
    const week = '日一二三四五六';
    const weekday = year
        ? new Date(Date.UTC(year, month - 1, day)).getUTCDay()
        : week.indexOf(first[2]);
    if (weekday < 0 || (first[2] && week[weekday] !== first[2]))
        return;
    const closed = off[1] ? '六日' : off[2];
    const skip = (i) => closed.includes(week[(weekday + i) % 7]);
    const exclude = inclusion.startsWith('不');
    if (skip(0) && (!exclude || start !== '送修'))
        return;
    let days = exclude ? 0 : -1;
    for (let counted = 0; counted < n;) {
        days++;
        if (!skip(days))
            counted++;
    }
    const result = calendarAnswer(first[1], days, anchors);
    if (!result)
        return;
    const rule = (exclude ? '不含' : '含') + start + '当天，跳过' + (off[1] || '周' + off[2]);
    const calculation = rule + '，第' + n + '个' + kind + '，' + result.calculation;
    return { ...result, evidence, includeSince, calculation };
}
