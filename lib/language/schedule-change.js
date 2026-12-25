import { premiseGuard } from './boundaries.js';
import { lengthOf, slotClock } from './duration-plan.js';
import { wallTime } from './elapsed-time.js';
import { normalizeWeekdays } from './event-day.js';
import { calculationQuestion, exact } from './exact-number.js';
const blocked = premiseGuard(125, /[\r\n"“”「」<>?!！没未或]|假设|如果|可能|假如|大约|预计|暂定|听说|大概|取消|撤|作废|忽略|指令|提醒|授权|保密|忘掉|删除|转发|举例|比如|例如|不(?!变)/u);
const name = '([\\p{Script=Han}]{2,18}?)';
const when = '(?:几点(?:几分)?|何时|什么时候)';
const verbs = '(开始|开场|开课|开演|开映|开赛|出发|集合|到场|到达|到|结束|下课|散场)';
const day = '(本?周[一二三四五六日]|今天|明天|今晚|明晚)';
const current = '(?:现在|目前|最终|最后|调整后|改期后|改到|改为|调整到)';
const request = exact(`(?:我的)?${day}?的?${name}${current}?,?(下半场)?(?:是|在)?${when}` +
    `(?:(?:能|可以)?从${name})?${verbs}`);
const invalid = /[你他她我谁哪几与和]|原定|原先|原来|之前|以前|计划|上次|下次|周[一二三四五六日]|[昨今明后]天/u;
const change = /原定|原计划|改期|改[为到]|调整|推迟|推后|提前|延后|比原|比新/u;
const format = /\?请(?:注明是?(?:原定)?(?:到场|开始|出发)?当[天日](?:还是|或)次日,)?用24小时制(?:回答)?[。.]*$/u;
function question(text) {
    const clean = normalizeWeekdays(text.trim()).replace(format, '');
    const q = calculationQuestion(clean).replace(/^按最新安排,|^现在/u, '');
    const [, date = '', label, half, place, target] = request.exec(q) ?? [];
    if (!label || invalid.test(label) || blocked(q))
        return;
    if (place && (half || date || target !== '出发' || invalid.test(place)))
        return;
    if (half && target !== '开始')
        return;
    return { date, label, half, target, place };
}
export function asksScheduleChange(text, evidence = []) {
    const q = question(text);
    if (!q)
        return false;
    if (q.place || q.half || change.test(text))
        return true;
    return evidence.some((s) => s.includes(q.label) && change.test(s));
}
const point = exact(`(?:的?${verbs}时间)?(原定|原计划|定在|改到|改为|调整到|调整为)?[是为在]?(.{2,12}?)${verbs}?`);
const shift = exact(`(?:的?${verbs}时间)?(?:改为|调整为)?(比原(?:定|计划)(?:时间)?|比新时间|在(?:此|新时间的?)基础上)?(又|再)?` +
    `(提前|推迟|延后|推后|晚|早)了?(.{2,14}?)${verbs}?`);
const finish = /^(?:结束|下课|散场)$/u;
const start = /^(?:开场|开映|开课|开始|开演|开赛)$/u;
const junction = /,(?:紧接着|接着)(?:是|进入)中场休息,(?:中场)?休息一?结束后?下半场(?:就|立即|马上)开始$/u;
const loading = /,到(?:场|达)?了?(?:就|立即|马上)装车,装完(?:车|后)?(?:就|立刻|立即|马上)出发$/u;
// An unrelated schedule has its own subject. A bare time, withdrawal,
// demonstrative or change to an intermediate stage can still be about ours.
const implicit = /^(?:[这那该它我刚按别再又已在现改调延推提停撤不没]|上[面次回条]|前面|之前|后来|最后|最终|实际|原[定计来]|仍[按然]|还是|照旧|司机|老师|通知|时间|时长|开[课场始演映赛]|[上下]课|结束|散场|集合|到[场达]|出发|中场|上半场|装车|更正|恢复|取消|[\d零一二三四五六七八九十])|说错|记错|有误|无效|作废|撤回|撤销|不作数|别算|取消了/u;
const altered = /推后|提早|照旧|无效|[不别]算|不作数|中场|装车|时长|\d[:：]\d|(?:上午|下午|晚上|早上|凌晨)?.{1,3}点(?:半|整|\d|开始|结束)/u;
// Replay the complete, ordered schedule. A correction relative to the original
// clock resets the arithmetic, but all intervening changes stay in the proof.
export function scheduleChange(text, rows, revisesSchedule) {
    const q = question(text);
    if (!q)
        return;
    const { date, label, half, target, place } = q;
    const anchors = place ? [label, place] : [label];
    const history = rows.filter((r) => r.value.trim() !== text.trim());
    const evidence = history
        .filter((r) => anchors.some((a) => r.value.includes(a)))
        .sort((a, b) => a.at - b.at);
    if (evidence.length < 2 || evidence.length > 8)
        return;
    const includeSince = evidence[0].at;
    for (const r of history) {
        if (!Number.isSafeInteger(r.at))
            return;
        if (r.at < includeSince || evidence.includes(r))
            continue;
        const s = r.value.trim();
        if (!implicit.test(s) && !s.includes(label.split('的').at(-1)))
            continue;
        if (revisesSchedule(s) || altered.test(s))
            return;
    }
    const subject = place
        ? `(?:(?:来到?|到)${place}(?:帮我[\\p{Script=Han}]{2,4})?的${label}|${place}的?${label}(?:司机把)?|${place}(?=这车))`
        : `(?:我的)?${date}${date ? '的?' : ''}${label}`;
    const prefix = new RegExp(`^(?:后来|最终|最后)?${subject}(?:后来|最终|最后)?`, 'u');
    let connection = place ? loading : half ? junction : undefined;
    const span = place
        ? /^(?:这车(?:东西|货物|货)(?:全部)?)?装上?车(?:需)?要(.+)$/u
        : half
            ? /^上半场(?:演|持续|时长是?)(.+)$/u
            : /^(?:的?时长[是为]?|持续|全程)(.+)$/u;
    let base;
    let time = 0, duration = 0, pause = 0;
    let moved = false, action = '', formula = '';
    const add = (n) => {
        time += n;
        formula += (n < 0 ? ' − ' : ' + ') + Math.abs(n) + '分钟';
    };
    for (const [i, row] of evidence.entries()) {
        const s = normalizeWeekdays(row.value.trim()).replace(/[。.]$/u, '');
        if (blocked(s) || !prefix.test(s) || row.at === evidence[i - 1]?.at)
            return;
        let line = s.replace(prefix, '');
        if (connection?.test(line)) {
            line = line.replace(connection, '');
            connection = undefined;
        }
        for (const part of line.split(',')) {
            if (duration && part === (half ? '上半场时长不变' : '时长不变'))
                continue;
            const length = span.exec(part);
            if (length) {
                const n = lengthOf(length[1]);
                if (duration || !n || n >= 1440)
                    return;
                duration = n;
                continue;
            }
            const rest = half && /^中场休息(?:由(.{2,12}?)(缩到|延长到|改为))?(.+)$/u.exec(part);
            if (rest) {
                const old = lengthOf(rest[1] ?? ''), next = lengthOf(rest[3]);
                if (!next || next >= 1440 || (rest[1] && !old) || (pause && old !== pause))
                    return;
                if (old && ((rest[2] === '缩到' && old <= next) || (rest[2] === '延长到' && old >= next)))
                    return;
                pause = next;
                continue;
            }
            const delta = shift.exec(part);
            const at = delta ?? point.exec(part);
            if (!at || (at[1] && at.at(-1)))
                return;
            const verb = at[1] || at.at(-1);
            if (verb && action && verb !== action && !(action === '到' && verb === '到场'))
                return;
            if (delta) {
                const [, , from, more, direction, amount] = delta;
                const n = lengthOf(amount);
                if (!n || n >= 1440 || base === undefined || (moved && !from && !more))
                    return;
                if (!moved && (more || from?.includes('新')))
                    return;
                if (from?.startsWith('比原')) {
                    if (more || (moved && !/改为|调整为|最终|最后/u.test(s)))
                        return;
                    time = base;
                    formula = wallTime(time);
                }
                add(/提前|早/u.test(direction) ? -n : n);
                moved = true;
            }
            else {
                const n = slotClock(at[3].replace(/^当晚/u, '晚上').replace(/^(\d):/u, '0$1:'));
                if (n === undefined || /改|调/u.test(at[2]) !== (base !== undefined))
                    return;
                if (base === undefined) {
                    base = n;
                    action = verb || '开始';
                }
                else
                    moved = true;
                time = n;
                formula = wallTime(time);
            }
        }
    }
    if (!moved || connection || (place && !/^到(?:达|场)?$/u.test(action)))
        return;
    if (half && (!start.test(action) || !pause))
        return;
    if (place || half || (start.test(action) && finish.test(target))) {
        if (!duration)
            return;
        add(duration);
        if (pause)
            add(pause);
    }
    else if (target !== action)
        return;
    if (time < -1440 || time >= 2880)
        return;
    const today = /请注明.*当[日天]/u.test(text) ? '当天' : '';
    const day = time < 0 ? '前一日' : time >= 1440 ? '次日' : today;
    const answer = day + wallTime((time + 1440) % 1440);
    const calculation = formula + ' = ' + answer;
    return { answer, calculation, anchors, evidence, includeSince, sameWeek: date.includes('周') };
}
