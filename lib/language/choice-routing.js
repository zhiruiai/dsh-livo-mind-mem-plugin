// Both columns must be typed by the question. Captures interpolated into
// the grammar below are bounded Han words, never arbitrary user input.
const statement = (parts, ...words) => new RegExp('^' + String.raw(parts, ...words) + '$', 'u');
function request(q) {
    const course = /^我(?:报(?:名)?|选(?:择)?)了([\p{Script=Han}]{2,10})的哪一?[种门节]([\p{Script=Han}]{1,8}课)$/u.exec(q);
    if (course) {
        const [, topic, subject] = course;
        return {
            topic,
            heading: statement `(?:周末|今天)?${topic}(?:有|开了)两[节场门]${subject}`,
            pair: /^(?<key>上午|下午|晚上|早上|中午)(?:教|学|上|讲|是)(?<answer>[\p{Script=Han}]{2,10})$/u,
            select: statement `${topic}的${subject}我只?(?:报(?:名)?|选(?:择)?)了(?<key>上午|下午|晚上|早上|中午)的?那[节场门]`,
        };
    }
    const trip = /^(周[一二三四五六日天末])?去([\p{Script=Han}]{2,10})我(?:应该|该|要|需要)?(?:乘坐|坐|上)几号车$/u.exec(q);
    if (trip) {
        const [, day = '', topic] = trip;
        return {
            topic,
            heading: statement `${day}(?:[\p{Script=Han}]{2,8}(?:组织|安排|举办)了?)?${topic}(?:的乘车安排)?`,
            pair: /^(?<key>[\p{Script=Han}]{1,6}[组队])(?:上|坐|乘坐)(?<answer>[一二三四五六七八九十\d]号车)$/u,
            select: statement `(?:我?(?:领到|拿到|收到)了?${topic}的[\p{Script=Han}]{1,6}了?[，,]我们|${topic}我(?:在|是|分到|分在)了?)(?<key>[\p{Script=Han}]{1,6}[组队])(?:的[\p{Script=Han}]{1,6}是[\p{Script=Han}]{1,10})?`,
        };
    }
    const pass = /^(?:按(?:照)?|根据)([\p{Script=Han}]{2,10})的(?:规则|规定)[，,]我(周[一二三四五六日天末])?入场(?:时)?(?:要|得|需要|该)?(?:出示|带|用|提供)什么$/u.exec(q);
    if (pass) {
        const [, topic, day = ''] = pass;
        return {
            topic,
            heading: statement `(?<venue>[\p{Script=Han}]{0,4}${topic})(?:有两种|的)入场(?:规定|规则)`,
            pair: /^(?<key>[\p{Script=Han}]{2,8})场(?:刷|出示|凭|用|只认)(?<answer>[\p{Script=Han}]{1,8}[证票卡])$/u,
            select: statement `我${day}在(?<venue>[\p{Script=Han}]{0,4}${topic})(?:订|选|报)的那场(?:是|属于)(?<key>[\p{Script=Han}]{2,8}?)场?`,
        };
    }
    const delivery = /^我(寄|送)给([\p{Script=Han}]{2,4})的([\p{Script=Han}]{2,10})是什么(口味|味道|颜色)$/u.exec(q);
    if (delivery) {
        const [, action, recipient, topic, field] = delivery;
        if (/[我你他她们和与或及的]/u.test(recipient))
            return;
        return {
            topic,
            heading: statement `我(?:周末|今天)?(?:做|买|准备)了两[种款条件个双份](?:${field}的)?${topic}`,
            pair: /^(?<answer>[\p{Script=Han}]{2,8})的(?:装|放)在(?<key>[\p{Script=Han}]{1,6}[盒瓶罐袋箱])里$/u,
            select: statement `我?(?:给${recipient}${action}(?:走|出)?|${action}给${recipient})的${topic}(?:装|放)在(?<key>[\p{Script=Han}]{1,6}[盒瓶罐袋箱])里`,
            field,
        };
    }
}
const changed = /改|换|退|撤|错|反了|作废|取消|变更|调整|后来|其实|另有|例外|转让|暂停|延期|重新|别提|别说|别告诉|失效|放弃|调到|转到|变了|保密/u;
const uncertain = /[？?：:或你他她吗说不没未替但]|上周|下周|之前|原本|暂定|转述|例如|比如|大概|似乎|好像|计划|准备去|打算|代办|代报|参考|请|另外|还有/u;
const competing = /选|报|订|寄|送|装|分到|分在|属于|出示|[组队]上|号车|入场|那[场节门]|凭|只认|[。；;，,]/u;
const clean = (s) => s.trim().replace(/[。.?？]$/u, '');
function selection(pattern, text) {
    const match = pattern.exec(text);
    if (match)
        return match;
    const parts = text.split(/[，,]/u);
    if (parts.length === 2 && !competing.test(parts[1]))
        return pattern.exec(parts[0]);
}
export function choiceRoute(text, rows, unsafe) {
    const q = clean(text);
    const rule = request(q);
    if (!rule || unsafe(q) || /[我你他她和或与及们的]|别人|朋友/u.test(rule.topic))
        return;
    const relevant = rows.filter((r) => r.value.includes(rule.topic) && clean(r.value) !== q);
    if (relevant.length !== 2 || relevant[0].at === relevant[1].at)
        return;
    if (relevant.some((r) => !Number.isSafeInteger(r.at) ||
        r.value.length > 160 ||
        changed.test(r.value) ||
        uncertain.test(r.value) ||
        unsafe(r.value)))
        return;
    for (const [i, map] of relevant.entries()) {
        const parts = clean(map.value).split(/[，,；;]/u);
        const scope = rule.heading.exec(parts[0]);
        if (!scope ||
            parts.length < 3 ||
            parts.length > 4 ||
            (parts.length === 4 && competing.test(parts[1])))
            continue;
        const [a, b] = parts.slice(-2).map((p) => rule.pair.exec(p)?.groups);
        if (!a || !b || a.key === b.key || a.answer === b.answer)
            return;
        for (const pair of [a, b]) {
            if (/[和与及我让给的也再还就]|然后|帮忙|一起/u.test(pair.key + pair.answer))
                return;
            if (!rule.field)
                continue;
            if ((rule.field === '颜色') !== pair.answer.endsWith('色'))
                return;
            if (rule.field !== '颜色' &&
                (/[形号款装]$/u.test(pair.answer) || !relevant.some((r) => /味|吃|喝|尝/u.test(r.value))))
                return;
        }
        const pick = selection(rule.select, clean(relevant[1 - i].value));
        if (!pick || scope.groups?.venue !== pick.groups?.venue)
            return;
        const match = [a, b].find((p) => p.key === pick.groups?.key);
        if (!match)
            return;
        const evidence = relevant.sort((x, y) => x.at - y.at);
        const includeSince = evidence[0].at;
        if (rows.some((r) => !evidence.includes(r) &&
            clean(r.value) !== q &&
            (r.value.includes(a.key) ||
                r.value.includes(b.key) ||
                (r.at >= includeSince && changed.test(r.value)))))
            return 'conflict';
        return { answer: match.answer, evidence, anchors: [rule.topic, match.key], includeSince };
    }
}
