// Only reformat a complete numerical result when the user or host
// explicitly asks for the answer alone. Never solve an expression here.
const only = /(?:只|仅)(?:给|写|要|说|输出|返回)(?:出)?(?:所问的|最终的?)?(?:答案|结果)|不加解释|无需解释/u;
const explain = /过程|列式|解释|推导|详细|步骤|理由|公式|逐步|说明|分别|原因|分析|依据/u;
export function asksOnlyResult(system, q) {
    const directions = system + '\n' + q;
    return (!/(?:不要|不应|不能|禁止|不许|无需)(?:只|仅)/u.test(directions) &&
        only.test(directions) &&
        !/为什么|怎么|几号|星期几|哪些|还是|分别|几月|哪天|每项/u.test(q) &&
        !explain.test(directions.replace(/(?:不(?:需(?:要)?|要|用|必|加)|无需|省略)(?:给出|提供|写出)?(?:计算)?(?:解释|过程|步骤|理由|列式|推导|分析)/gu, '')));
}
// Do not turn a guess, quotation, conditional calculation or range
// into an unconditional statement.
const caveat = /[“”「」"'?<>{}？~～≤≥≈]|猜|可能|大概|左右|还是|应该|预计|估计|试算|举例|若|假[如设]|如果|也许|或|未知|不能|无法|不足|不确定|不知道|没[有给说明]|不清楚|缺少|未计|另外|另有|但|存疑|待定|尚未|大约|不一定|例外|核实|争议|疑问|待确认|不含|未含|约为|有误|估算|不包括|示[例意]/u;
const bounds = /至少|至多|最多|最少|不低于|超过|不少于|[多少高低]于|上限|下限|以上|以下|余数|取整/u;
const value = /^((?:次日|翌日)?(?:[01]?\d|2[0-3])[:：][0-5]\d|(?:0|[1-9]\d{0,7})(?:\.\d{1,4})?)\s*([\p{Script=Han}]{0,7})$/u;
const units = /^(分钟|小时|公斤|千克|毫米|厘米|公里|毫升|千米|[个份张枚件袋瓶支本条箱盒幅台卷套页组块元克米升轮批趟天周次辆杯盘人家只颗])/u;
// The displayed number must agree with the final complete equation.
// Only flat sums/differences or products/ratios are supported. Never
// run code from a reply, round a close result or repair a wrong answer.
function consistent(before, n) {
    // Do not discard the high digits of a grouped number, or a competing
    // answer preceding a later example.
    if (/\d\s*[,，\s]\s*\d|(?:答案|结果)[：:]\s*\d+[^=＝]*[。\n]/u.test(before))
        return false;
    const lhs = before
        .split(/[\n，,。；;：]/u)
        .at(-1)
        .replace(/\s+/gu, '')
        .replace(/^(?:合计|总计|共计?|剩余|剩下|还剩|总共|(?:所以|因此)\p{Script=Han}{1,6}是)/u, '');
    const clock = /^([01]?\d|2[0-3]):([0-5]\d)([+−-])(\d{1,3})分钟$/u.exec(lhs);
    if (clock) {
        const minutes = Number(clock[1]) * 60 + Number(clock[2]) + (clock[3] === '+' ? 1 : -1) * Number(clock[4]);
        const target = /^([01]?\d|2[0-3])[:：]([0-5]\d)$/u.exec(n);
        return !!target && minutes === Number(target[1]) * 60 + Number(target[2]);
    }
    if (!/^\d{1,8}(?:\.\d{1,4})?(?:[+−×÷*/-]\d{1,8}(?:\.\d{1,4})?){1,8}$/u.test(lhs))
        return false;
    if (/[+−-]/u.test(lhs) && /[×÷*/]/u.test(lhs))
        return false;
    const parts = lhs.split(/([+−×÷*/-])/u);
    let amount = Number(parts[0]);
    for (let i = 1; i < parts.length; i += 2) {
        const v = Number(parts[i + 1]), op = parts[i];
        amount =
            op === '+'
                ? amount + v
                : op === '-' || op === '−'
                    ? amount - v
                    : op === '×' || op === '*'
                        ? amount * v
                        : amount / v;
        if (!Number.isFinite(amount) || Math.abs(amount) > Number.MAX_SAFE_INTEGER)
            return false;
    }
    return amount === Number(n);
}
function parse(q, s) {
    const v = value.exec(s
        .replace(/^\*\*(.+?)\*\*$/u, '$1')
        .replace(/[。.]$/u, '')
        .trim());
    if (!v)
        return;
    const [, n, rest] = v;
    if (/[:：]/u.test(n))
        return !rest && /几点|何时|什么时候/u.test(q) ? { n, unit: '' } : undefined;
    if (!/多少|几|多久|多长时间/u.test(q) || /几点|何时|什么时候/u.test(q))
        return;
    if (!rest)
        return { n, unit: '' };
    const unit = units.exec(rest)?.[0];
    if (!unit || !q.includes(unit) || (rest !== unit && !q.includes(rest.slice(unit.length))))
        return;
    return { n, unit };
}
export function finalResult(q, text) {
    if (caveat.test(text) ||
        bounds.test(text) ||
        !/[+\-×÷*/−]/u.test(text) ||
        (text.match(/(?:答案|结果)[：:]/gu)?.length ?? 0) > 1)
        return;
    const eq = Math.max(text.lastIndexOf('='), text.lastIndexOf('＝'));
    if (eq < 1)
        return;
    const pieces = text
        .slice(eq + 1)
        .trim()
        .split(/(?:\n+|[。]\s*(?=(?:答案|结果)[：:]))/u)
        .map((s) => s.trim())
        .filter(Boolean);
    if (!pieces.length || pieces.length > 2)
        return;
    const result = parse(q, pieces[0]);
    if (!result || !consistent(text.slice(0, eq), result.n))
        return;
    if (pieces.length === 1)
        return result.n + result.unit;
    const last = parse(q, pieces[1].replace(/^(?:最终)?(?:答案|结果)[：:]\s*/u, ''));
    if (!last || last.n !== result.n || (last.unit && result.unit && last.unit !== result.unit))
        return;
    return last.n + last.unit;
}
