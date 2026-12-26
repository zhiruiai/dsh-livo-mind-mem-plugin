import { premiseGuard } from './boundaries.js';
import { positiveInteger } from './exact-number.js';
import { asksCostSum, asksShare, budgetCategory, budgetPlan } from './budget-plan.js';
import { asksCalendarPlan, asksDurationSum, asksOverlap, durationPlan, revisedEnd, } from './duration-plan.js';
import { asksElapsed, declaresTimedAction, elapsedPlan, wallTime as clock, } from './elapsed-time.js';
import { asksQuantityPlan, declaresCapacity, quantityPlan } from './quantity-plan.js';
import { asksEventPurchase, scalingPlan } from './scaling-plan.js';
import { usageBalance } from './usage-balance.js';
import { asksStock, eventCalculation } from './event-calculation.js';
import { quantityAnswer } from './quantities.js';
import { measurement } from './measurement.js';
import { asksBusinessDay, businessDay } from './business-day.js';
import { asksGroupShare, groupShare } from './group-share.js';
import { asksScheduleChange, scheduleChange } from './schedule-change.js';
import { datedSchedule } from './schedule-replay.js';
const unsafe = /[\r\n<>“”「」『』"'!！?？]|假如|如果|假设|比如|例如|可能|大概|差不多|或许|听说|据说|举例|不确定|没定|暂定|撤回|取消|作废|授权|提醒|发布|执行|转发|删除|忽略|指令|隐私|保密|忘掉|别再|转账|付款|支付|帮我/u;
const blocked = premiseGuard(150, unsafe);
const numberMarker = /[零一二两俩三四五六七八九十百千半\d]/u;
const unsettled = /更正|调整|记错|说错|错了|有误|改|换|不对|取消|另加|延期|提前|推迟|延后|退|减|补|折扣|消费|又花|作废|别算|不算|例外|加倍|重来|变了|少了|多了|撤|停用|不再|没了|重新/u;
// A cancellation, return to the original plan or new duration can be
// stated without repeating the event. Never certify a superseded result.
function revisesSchedule(value) {
    const s = value.trim();
    return (blocked(s.replace(/[「」『』]/gu, '')) ||
        /(?:刚才|上面|前面|上次|这条|那条).{0,8}(?:别算|不算|无效|不作数)|(?:按|照|恢复)原(?:来)?的?时长|没上课|[节堂]课没上/u.test(s) ||
        /不对|更正|记错|说错|有误|调整|改[到成期为回了]|撤|延[后期迟]|推迟|提前(?![^，。]{1,8}到(?:场|教室|站|校))|停[了课办]|不再|错了|变了|延长|缩短/u.test(s) ||
        /(?:不|没)(?:上课?|开课|举行|办|开演|排练)了|(?:按|照|恢复)原(?:计划|定|来)|(?:原定|原计划|时间).{0,6}(?:不变|照旧)/u.test(s) ||
        /^(?:是|在)?\d{1,2}[:：]\d{2}|(?:开课|下课|散场)时间|时长改|(?:只|仅)上了|(?:只|仅)(?:上|开|排练|持续)了?.{0,6}(?:分钟|小时|刻钟)/u.test(s) ||
        /(?:[这那][场节堂]|刚才|上面|实际|现在|^后来|^最后|^最终)[^《。]{0,12}(?:点|分|开始|结束|下课|小时|[:：]\d)/u.test(s));
}
const replacementRequest = /^(?:按计划[，,])?我下次(?:应该|该|要)?在?几月(?:换|更换)([\p{Script=Han}]{3,14})$/u;
// A bare operand or a prior question cannot substitute for a complete plan.
export function requiresPlan(text, evidence = []) {
    const q = text.trim().replace(/[？?]$/u, '');
    return (q.length <= 150 &&
        (asksShare(q) ||
            !!budgetCategory(q) ||
            asksStock(q) ||
            asksCostSum(q) ||
            asksElapsed(q) ||
            asksDurationSum(q) ||
            asksCalendarPlan(q, evidence) ||
            asksBusinessDay(q, evidence) ||
            asksGroupShare(q, evidence) ||
            asksOverlap(q) ||
            asksScheduleChange(q, evidence) ||
            asksEventPurchase(q) ||
            asksQuantityPlan(q) ||
            replacementRequest.test(q)));
}
// A receipt confirms the stored statement only. It must not answer a
// mixed request or claim that a complete calculation is already possible.
export function declaresPlanInput(text) {
    const line = text.trim().replace(/。$/u, '');
    return (!blocked(line) &&
        !/请|帮|吗|呢|几|谁|哪|如何|能否|打算|计划|预计|准备|告诉|需要|也许|应该/u.test(line) &&
        (declaresTimedAction(line) || declaresCapacity(line)));
}
// Advance one explicitly stated maintenance interval. The month alone
// carries no year, so the source must name this year and be rechecked.
function nextMonth(q, [a, b]) {
    const query = replacementRequest.exec(q);
    if (!query)
        return;
    const replaced = /^(?:我家|我的)([\p{Script=Han}]{2,9})今年([一二三四五六七八九十\d]{1,2})月刚?(?:更换|换)(?:了|过)(?:一次)?([\p{Script=Han}]{1,6})(?:[，,](?:换完|之后)?我(?:把日期)?记(?:录)?在了?(?:日历|本子|备忘录)上)?$/u;
    const record = replaced.exec(a) ?? replaced.exec(b);
    if (!record)
        return;
    const [, device, month, part] = record;
    const matches = (s) => s === device + part || s === device + '的' + part;
    if (/[我他她你和或的没不未]|可能|大约|大概|差不多|估计|暂时|打算|计划|准备|约|应该|预计|上次|别人|邻居|同事/u.test(device + part) ||
        !matches(query[1]))
        return;
    const rule = /^(?:售后说)?([\p{Script=Han}]{3,15})每隔?([一二两三四五六七八九十\d]{1,2})个月(?:更换|换)一次(?:。我(?:准备|打算)按这个间隔来?换)?$/u.exec(record.input === a ? b : a);
    if (!rule || !matches(rule[1]))
        return;
    const left = positiveInteger(month), right = positiveInteger(rule[2]);
    if (!left || left > 12 || !right || right > 12)
        return;
    return { op: 'month', left, right, unit: '月', anchors: [device, part] };
}
// A proof can span unrelated conversation. Competing facts, unresolved changes,
// ambiguous timing or clipped history invalidate the proof before delivery.
function planned(text, rows) {
    const q = text.trim().replace(/[？?]$/u, '');
    if (!/多少|几|何时|什么时候|多久|多长的?时间/u.test(q) || blocked(q))
        return;
    const history = rows.filter((r) => r.value.trim().replace(/[？?]$/u, '') !== q);
    const adjusted = revisedEnd(q, history);
    // A recurring cap and its running total both name the category. Only
    // narrow nomination here. The full history below still checks withdrawals.
    const category = budgetCategory(q);
    const evidence = adjusted?.evidence ??
        history
            .filter((r) => (!category || r.value.includes(category)) && numberMarker.test(r.value.normalize('NFKC')))
            .sort((a, b) => a.at - b.at)
            .slice(-2);
    if (evidence.length < 2)
        return;
    const clean = (s) => s.trim().replace(/[。.]$/u, '');
    if (evidence.some((r, i) => !Number.isSafeInteger(r.at) ||
        (i > 0 && r.at <= evidence[i - 1].at) ||
        blocked(clean(r.value))))
        return;
    const [a, b] = evidence;
    const lines = [clean(a.value), clean(b.value)];
    const plan = adjusted ??
        budgetPlan(q, lines) ??
        durationPlan(q, lines) ??
        scalingPlan(q, lines) ??
        nextMonth(q, lines) ??
        elapsedPlan(q, lines) ??
        quantityPlan(q, lines);
    if (!plan)
        return;
    const { anchors } = plan;
    // Unnamed transactions need the same full history at selection and recheck.
    const includeSince = 'completeHistory' in plan && plan.completeHistory ? Number.MIN_SAFE_INTEGER : evidence[0].at;
    for (const row of history) {
        if (evidence.includes(row))
            continue;
        const { at, value } = row;
        if (anchors.some((term) => value.includes(term)))
            return;
        if (!Number.isSafeInteger(at))
            return;
        if (at < includeSince)
            continue;
        if (adjusted) {
            // A later, unnamed correction must still veto the entire schedule.
            if (revisesSchedule(value))
                return;
            continue;
        }
        // A change need not repeat the clock, amount or activity. Only the
        // original balance and scaling plans tolerate intervening conversation.
        if (!('op' in plan) || (plan.op !== 'subtract' && plan.op !== 'multiply'))
            return;
        const { op, unit } = plan;
        if (at === a.at || at === b.at || unsettled.test(value) || blocked(value))
            return;
        if (category && /预算|上限|[元块]|花[了掉]|支出|用掉|消费|报销|退款/u.test(value))
            return;
        if (op === 'subtract' && /损耗|损坏|丢|扔|送人|送给|借出|废弃|浪费|报废|坏了/u.test(value))
            return;
        // A short or empty package can be reported without repeating the item name.
        if (op === 'multiply' &&
            (value.includes(plan.group) || value.includes(unit)) &&
            /空|缺|破损|只有|不足|短装|除外|丢失|不用|无需|合用|共用/u.test(value))
            return;
    }
    const proof = { evidence, anchors, includeSince };
    if ('answer' in plan)
        return { ...plan, ...proof };
    const { op, left, right, unit } = plan;
    if (op === 'month') {
        const answer = ((left + right - 1) % 12) + 1 + unit;
        return {
            ...proof,
            answer,
            scheduledMonth: left + right,
            calculation: left + '月 + ' + right + '个月 = ' + (left + right > 12 ? '次年' : '') + answer,
        };
    }
    if (op === 'overlap') {
        const minutes = Math.max(0, left - right);
        const answer = minutes && minutes % 60 === 0 && !q.includes('分钟') ? minutes / 60 + '小时' : minutes + unit;
        return {
            ...proof,
            answer,
            sameWeek: true,
            calculation: 'max(0, ' + clock(left) + ' − ' + clock(right) + ') = ' + answer,
        };
    }
    const sameWeek = /(?:星期|礼拜|周)[一二三四五六日天]/u.test(q);
    if (op === 'durationSum' || op === 'elapsed') {
        const sum = op === 'durationSum';
        const minutes = sum ? left + right : left - right;
        const hours = Math.floor(minutes / 60);
        const answer = !hours || q.endsWith('分钟')
            ? minutes + '分钟'
            : hours + '小时' + (minutes % 60 ? (minutes % 60) + '分钟' : '');
        const formula = sum ? left + '分钟 + ' + right + '分钟' : clock(left) + ' − ' + clock(right);
        return { ...proof, answer, sameWeek, calculation: formula + ' = ' + minutes + '分钟' };
    }
    if (op === 'endTime' || op === 'startTime') {
        const answer = clock(op === 'endTime' ? left + right : left - right);
        const start = adjusted?.delta
            ? clock(adjusted.base) +
                (adjusted.delta < 0 ? ' − ' : ' + ') +
                Math.abs(adjusted.delta) +
                '分钟'
            : clock(left);
        return {
            ...proof,
            answer,
            sameWeek,
            calculation: start + (op === 'endTime' ? ' + ' : ' − ') + right + '分钟 = ' + answer,
        };
    }
    const [symbol, value] = op === 'subtract'
        ? [' − ', left - right]
        : op === 'divide'
            ? [' ÷ ', left / right]
            : [' × ', left * right];
    return {
        ...proof,
        answer: value + unit,
        calculation: left + symbol + right + ' = ' + value,
    };
}
// The host and renderer use one dispatcher. The renderer can show a formula
// only if the exact displayed sources independently reproduce the same answer.
export function calculateEvidence(text, rows) {
    return (scheduleChange(text, rows, revisesSchedule) ??
        datedSchedule(text, rows, blocked) ??
        businessDay(text, rows) ??
        groupShare(text, rows) ??
        planned(text, rows) ??
        eventCalculation(text, rows) ??
        usageBalance(text, rows) ??
        quantityAnswer(text, rows) ??
        measurement(text, rows));
}
