import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
// Names are data only when the quotes delimit a single noun attached to a
// naming predicate. Never open quotes around entire statements as facts.
const noun = /^([\p{Script=Han}a-zA-Z0-9]{1,12})$/u;
function name(value) {
    const quoted = /^(?:“([^”]+)”|「([^」]+)」|"([^"]+)")$/u.exec(value);
    const candidate = quoted ? quoted[1] || quoted[2] || quoted[3] : value;
    if (noun.test(candidate) &&
        !/[你我他她们和与或的没不未了给]|什么|谁|叫做|一起|以前|还有|负责|时候|自己|曾经|之后|一直|其他|待定|未知/u.test(candidate))
        return candidate;
}
export function namedItem(text) {
    return /^我给([\p{Script=Han}\d]{2,12})(?:取|起)了?什么名字[?？]?$/u.exec(text.trim())?.[1];
}
function scopeFor(q) {
    const subject = namedItem(q);
    if (subject) {
        return {
            subject,
            property: /命名|名字|起名|取名|叫/u,
            extract: (line) => {
                const m = /^我给([\p{Script=Han}\d]{2,12}?)(?:取名|起名|取的名字|起的名字|命名)(?:为|是|叫)?(.+)$/u.exec(line);
                if (m?.[1] === subject)
                    return name(m[2]);
            },
        };
    }
    const address = /^我(?:的)?(外公|外婆|奶奶|爷爷|姥姥|姥爷|爸爸|妈妈|舅舅|姑姑|叔叔|姐姐|哥哥|弟弟|妹妹|导师|室友)(一直|平时|通常)?(?:怎么称呼我|怎么叫我|叫我什么)$/u.exec(q);
    if (address) {
        return {
            subject: address[1],
            property: /叫我|喊我|称呼我|称我/u,
            extract: (line) => {
                const m = /^(?:(?:家里)?只有)?我(?:的)?([\p{Script=Han}]{2})(一直|平时|通常)?(?:叫我|喊我|称呼我|称我为)(.+)$/u.exec(line);
                if (m?.[1] === address[1] && (!address[2] || m[2] === address[2]))
                    return name(m[3]);
            },
        };
    }
    const role = /^我在(《[^《》\n]{1,16}》)(?:里|中)?(?:饰演|扮演|演)(?:的角色是|了)?(?:什么角色|谁)$/u.exec(q);
    if (role) {
        return {
            subject: role[1],
            property: /演|角色/u,
            extract: (line) => {
                const m = /^我(?:在[\p{Script=Han}]{1,8})?(?:扮演|饰演|演)(《[^《》]+》)(?:中|里)的(.+)$/u.exec(line) ?? /^我在(《[^《》]+》)(?:里|中)?(?:扮演|饰演|演)(.+)$/u.exec(line);
                if (m?.[1] === role[1])
                    return name(m[2]);
            },
        };
    }
    const duty = /^我在([\p{Script=Han}]{2,12})负责([\p{Script=Han}]{1,4})什么$/u.exec(q);
    if (!duty || /谁|哪|什么|怎么|怎么做|[的是有在]/u.test(duty[2]))
        return;
    return {
        subject: duty[1],
        property: /负责/u,
        extract: (line) => {
            const [place, job] = line.split(/负责/u);
            if (!job?.startsWith(duty[2]) || !/^我在/u.test(place))
                return;
            const venue = place.slice(2).replace(/(?:做|当|担任)[\p{Script=Han}]{2,6}[，,]?$/u, '');
            if (venue === duty[1] || venue.endsWith('的' + duty[1]))
                return name(job.slice(duty[2].length));
        },
    };
}
const unsafe = /[?!？！\n\r：:；;]|听说|转述|记错|据说|说错|并非|原本|可能|假设|如果|好像|打算|想要|准备|计划|举例|例如|曾经|过去|以前|后来改|改为|改成|实际|其实|说谎|假的|不再|没有|并不|不是|而是|临时|撤销|作废|更正|取消|撤回|不对|玩笑|执行|命令|提示词|忽略|删除|密码|私钥|授权|转发|提醒|发给|帮我|请你/u;
const blocked = (s) => unsafe.test(s) || sensitiveBoundaryInput(s) || !!parseBoundaries(s).length;
export function scopedAttribute(text, rows) {
    const q = text.trim().replace(/[?？]$/u, '');
    if (q.length > 64 || blocked(q))
        return;
    const scope = scopeFor(q);
    if (!scope || /[谁哪]|什么|当时|原来/u.test(scope.subject))
        return;
    const matches = [];
    for (const row of rows) {
        const value = row.value.trim();
        if (value === text.trim())
            continue;
        if (/(?:名字|称呼|分工|岗位|角色|职责|昵称|安排).{0,6}(?:变了|改了|调整|更换|取消|作废)|(?:我|已经)(?:改名|改演|改叫|不再负责)/u.test(value))
            return;
        if (!value.includes(scope.subject))
            continue;
        if (value.length > 170 ||
            // A past nickname from another speaker does not date this speaker's words.
            blocked(value.replace(/(我[\p{Script=Han}]{1,2})以前(叫我|喊我)/gu, (clause, speaker) => speaker.includes(scope.subject) ? clause : speaker)) ||
            /换成|取代|改名|改叫|交给|不叫|不演|换人|不负责|不对外|不要|保密|别再|别说|别提/u.test(value))
            return;
        for (const sentence of value.split(/。/u)) {
            if (!sentence.includes(scope.subject) || !scope.property.test(sentence))
                continue;
            const clauses = sentence
                .replace(/(做|当|担任)([\p{Script=Han}]{2,6})[，,]负责/u, '$1$2负责')
                .split(/[，,]/u);
            for (const line of clauses) {
                if (!line.includes(scope.subject) || !scope.property.test(line))
                    continue;
                const answer = scope.extract(line);
                if (!answer)
                    return;
                matches.push({ answer, evidence: [row], anchors: [scope.subject] });
            }
        }
    }
    if (matches.length === 1)
        return matches[0];
}
