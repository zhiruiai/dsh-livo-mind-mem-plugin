// Remove question framing only. Statements still need to match in full.
export function calculationQuestion(text) {
    return text
        .trim()
        .replace(/^(?:请问|我想问一下)[，,]?\s*/u, '')
        .replace(/呢?[？?]$|呢$/u, '');
}
// Capture a bounded numeral, then reject ambiguous or incomplete place values.
export const exact = (body) => new RegExp('^' + body + '$', 'u');
// Bind a role only when one whole record supplies it, in any recall order.
export function matchRow(rows) {
    return (pattern) => {
        const re = exact(pattern);
        const matches = rows.map((s) => re.exec(s)).filter((m) => m !== null);
        return matches.length === 1 ? matches[0] : undefined;
    };
}
export const numeral = '([零一二两三四五六七八九十百千\\d]{1,7})';
// Exact non-zero integer operands only. Do not silently resolve shorthand
// such as 一百二 or quantities with a missing zero between place values.
export function positiveInteger(token) {
    if (/^[1-9]\d{0,3}$/u.test(token))
        return Number(token);
    if (token === '两')
        return 2;
    if (!token || token.length > 7 || !/^[一二三四五六七八九十百千零两]+$/u.test(token))
        return 0;
    const normalized = token.replace(/两(?=[千百])/gu, '二');
    let value = 0;
    let rest = normalized;
    let last = 0;
    const places = [
        ['千', 1000],
        ['百', 100],
        ['十', 10],
        ['', 1],
    ];
    for (const [unit, scale] of places) {
        if (!rest)
            break;
        if (unit && !rest.includes(unit))
            continue;
        if (last > scale * 10) {
            if (!rest.startsWith('零'))
                return 0;
            rest = rest.slice(1);
        }
        const implicitOne = unit === '十' && !last && rest.startsWith('十');
        const digit = implicitOne ? 1 : '一二三四五六七八九'.indexOf(rest[0]) + 1;
        if (!digit)
            return 0;
        if (!implicitOne)
            rest = rest.slice(1);
        if (!rest.startsWith(unit))
            return 0;
        rest = rest.slice(unit.length);
        value += digit * scale;
        last = scale;
    }
    return rest ? 0 : value;
}
