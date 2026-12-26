// Short, attributable declarations only. This grammar runs before approximate
// retrieval. It does not turn a question or a third party's words into a fact.
import { realizeConversationAct } from './conversation-act.js';
import { spokenAgreementSource } from './cue-agreement.js';
const han = /\p{Script=Han}/u;
const normalized = (s) => s.normalize('NFKC').toLowerCase().trim();
const tidy = (s) => s
    .trim()
    .replace(/^[「『“"'‘]|[」』”"'’]$/gu, '')
    .trim();
const hasSecret = /密[钥码]|口令|令牌|私钥|验证码|\b(?:token|secret|passphrase|password|api.?key)\b/iu;
const quotedReport = /(?:别人|他人|朋友|同事|她|他)(?:刚才|昨天|曾经)?(?:告诉我|说|问)|^\p{Script=Han}{2,16}(?:来电(?:话)?|发来消息|通知我)[，,]|转述|引用如下|转发如下|粘贴|举个例子|举例|假设|假如/u;
const questions = /[?？]|(?:是|叫|改成|换成)(?:什么|哪[个里种]|多少)|(?:吗|么)[。！!]?$/u;
const oldMarker = /^(?:以前|之前|此前|原来|原先|过去|当初|最初|曾经)/u;
const lead = /^(?:(?:补充一下|顺便说一声|对了|其实|提醒一下|更正一下|纠正一下|说错了|更正|纠正|请记住|记一下|记住|从现在起|从今天起|接下来|以后|今后|现在)[，,:：\s]*)+/u;
const possessive = /^(?:我(?:们)?的|我(?:们)?(?:平时|一直|常用|最喜欢|现在用|正在用|目前用|用|写|负责)的)/u;
const change = '(?:现在|目前|已经|刚刚|刚|正式|统一|暂时)?(?:改成了?|换成了?|改为了?|改用|换用|换到了?|改到了?|调整[成为到]了?|定[成为]|设[成为]|变成了?|改叫|叫做|叫作|叫|选用|是)';
const attribute = new RegExp('^(.{1,40}?)' + change + '(.+)$', 'u');
function property(field) {
    return field
        .trim()
        .replace(/(?:现在|目前|原来|之前|原先|以前|从前|本来|已经|刚刚|最初|以后|今后|后来)$/u, '')
        .trim();
}
function validField(field) {
    return (field &&
        !/[，,。！？;；]/u.test(field) &&
        !/是不是|能不能|有点|不再|不想|绝不|不是|不该|应该|如果|时候|这一次|这次|这回|今天的|暂时/u.test(field));
}
function item(key, value, cue, extra = {}) {
    return { key, value: tidy(value), cue, kind: 'fact', mode: 'explicit', ...extra };
}
function contract(s) {
    // A stated cue plus an instruction to the assistant. Preserve the actor
    // in scenario cues. "我说 X" stores X itself as the trigger phrase.
    const prefix = /^(?:(?:以后|下次|今后|到时候)[，, ]*)?(?:每当|每次|每逢|遇到|碰上|碰到|当|如果|要是|只要|一旦|等到|等)(.+)$/u.exec(s);
    const parts = prefix
        ? prefix[1].match(/^(.{1,100}?)(?:的时候|之后|以后|时|后)?(?:[，,]\s*(?:你就|你要|你|就)?(?:请你?|麻烦你)?|(?:的时候|之后|以后|时|后)(?:你就|就|请你?|你先)|(?:你就|就请|就先)|就(?=[给把帮别先提陪留用接问说写发]))(.+)$/u)
        : s.match(/^([^，,。；;]{2,80}?)(?:的时候|时|之后)[，,]?\s*(?:我希望你|我想请你|就请你|就(?=建议我)|你就|请你|麻烦你)(.+)$/u);
    if (!parts)
        return null;
    let cue = parts[1].replace(/^(?:我(?:再|跟你)?说|我(?:再)?发(?:给你)?)[：: ]*/u, '');
    cue = tidy(cue);
    let action = parts[2].trim();
    if (s.includes('就先' + action) || s.includes('你先' + action))
        action = '先' + action;
    if (!cue || !action || /^(?:我会|我要|我就|我能|应该会|他会|她会|就会|会有|可能会)/u.test(action))
        return null;
    if (!/我(?:再)?(?:说|发)|请|你就|你先|你要|我希望你/u.test(s) &&
        !/^(?:先|帮|给|提醒|建议|陪|别|不要|把|只|问我|等我|留|说|发给)/u.test(action))
        return null;
    return { key: 'when/' + normalized(cue), cue, value: action, kind: 'commitment', mode: 'adapt' };
}
// "我说「…」时，请你…" identifies the trigger literally. A short introductory
// sentence may explain the habit, but cannot remove an exception or turn a
// third party's dialogue into the user's instruction.
function spokenAgreement(text) {
    const sentences = text
        .split(/[。！!]/u)
        .map((s) => s.trim())
        .filter(Boolean);
    if (!sentences.length || sentences.length > 2)
        return null;
    const intro = sentences.length === 2 ? sentences[0] : '';
    if (intro &&
        (intro.length > 70 ||
            /[“”「」『』"：:]|只(?:有|限|在)|仅|限于|除非|假|如果|举例|比如|转述|禁止|不要|不用|不再|撤|以前|过去|昨天|曾经|上次|这次|仅此|今天/u.test(intro)))
        return null;
    const clause = sentences[sentences.length - 1];
    const m = /^(以后|今后|下次|当|每当|如果|等到|等)?[，, ]*我(?:再|对你|跟你)?(?:说|发给你|发|写下)[：: ]*([“「『"])([^“”「」『』"\r\n]{2,80})([”」』"])(时|的时候|之后|以后)?[，,]\s*(?:你就|你要|你可以|你|就)?(?:请你?|麻烦你)?(.{2,90})$/u.exec(clause);
    if (!m || (!m[1] && !m[5]) || { '“': '”', '「': '」', '『': '』', '"': '"' }[m[2]] !== m[4])
        return null;
    const cue = m[3].trim(), action = m[6].trim();
    if (!cue ||
        !/^(?:只|先|直接|就|可以)*(?:问|请我|让我|邀请我|提醒我|陪我|带我|向我|跟我|对我说|说一句|回我|回复)/u.test(action) ||
        /[。；;]|只限|仅限|除非|否则|不再按/u.test(action))
        return null;
    return {
        key: 'when/' + normalized(cue),
        cue,
        value: action,
        kind: 'commitment',
        mode: 'adapt',
        quote: clause,
    };
}
export function withdrawnPreference(value) {
    return /^(?:不再有(?:固定|特别)?偏好|取消(?:之前|原来)的偏好)了?$/u.test(value);
}
// Only normalize a complete, affirmative verb-object request. Substrings,
// shared topics and generically similar verbs are insufficient to act on.
function requestedActivity(task) {
    if (task.length > 40 ||
        !/^\p{Script=Han}+$/u.test(task) ||
        /如果|假如|可能|不要|不再|别|仅|只用|改用|按原|以后|之后|先把|顺便|发给|转发|然后|再去|帮他|帮她/u.test(task))
        return task;
    const nominal = /^(?:进行|做|开展)(?:一[轮次遍])?(\p{Script=Han}{2,15})(评审|审查|复核|校对|分析|整理|检查|测试)$/u.exec(task);
    if (nominal)
        task = nominal[2] + nominal[1];
    const object = /^把(?:这(?:几|一)?[份篇张个本段幅条])?(\p{Script=Han}{2,15}?)(校对|整理|归整|检查|压缩|翻译|导出|存成文件|的(?:体积|文件大小)缩小)(?:一下|一遍|好)?(?:给我)?$/u.exec(task);
    if (object) {
        const action = object[2];
        task = (action.startsWith('的') ? '压缩' : action === '存成文件' ? '导出' : action) + object[1];
    }
    return task
        .replace(/^(?:草拟|起草|撰写|编写|拟写|拟(?=一[份篇条封]))/u, '写')
        .replace(/^归整/u, '整理')
        .replace(/^评审/u, '审查')
        .replace(/^绘制/u, '画')
        .replace(/^(写|画|整理|检查|翻译|校对|审核|压缩|导出)(?:一|这|这几|几)[份篇张个本封条段幅](?=\p{Script=Han}{2,}$)/u, '$1')
        .replace(/^(整理|压缩|检查)(\p{Script=Han}{0,12})文件夹$/u, '$1$2目录')
        .replace(/^(?:给这(?:个|段)(?:函数|方法|接口|类|模块|组件))?(?:写|补写?|添加)(?:[一几]个)?(单测|单元测试|回归测试|集成测试)$/u, (_, kind) => '写' + (kind === '单测' ? '单元测试' : kind));
}
// Removing a single named scope must leave exactly the requested activity.
// This also handles an object qualified by the scope, e.g. 写…的周报.
export function preferenceScene(text, scope, cue) {
    const turn = normalized(text).replace(/[。!?]+$/u, '');
    const parts = scope ? turn.split(scope) : ['', turn];
    if (parts.length !== 2 || !cue || offScene(text))
        return false;
    const [before, after] = parts;
    const task = /^(?:在|关于|针对)?$/u.test(before)
        ? after.replace(/^(?:中|内|里)?[,:\s]*/u, '')
        : before.replace(/(?:给|为)$/u, '') + after.replace(/^(?:中|内|里|的)/u, '');
    const request = /^(?:我(?:正在|正|在|要|准备|打算|想|需要)|(?:请|麻烦|能否|能不能|可以)?你?(?:帮我|给我|替我|为我)|请你?)(.+)$/u.exec(task);
    const directive = request?.[1] ?? (/^把.+给我$/u.test(task) ? task : '');
    if (!directive)
        return false;
    const activity = directive.replace(/(?:吗|吧|[,。](?:请)?帮我(?:看看|看一下|开个头))$/u, '');
    const stored = normalized(cue);
    if (activity === stored)
        return true;
    // A present object can use a general style. A preference tied to "this"
    // object cannot be promoted into a rule for every object on later turns.
    if (/[这那]/u.test(stored))
        return false;
    return requestedActivity(activity) === requestedActivity(stored);
}
export function extractChinese(text, canonical = normalized) {
    if (!han.test(text) ||
        !text.trim() ||
        text.length > 600 ||
        /[\r\n`{}<>]/u.test(text) ||
        hasSecret.test(text) ||
        quotedReport.test(text))
        return [];
    const original = text.trim().replace(/[。.!！]+$/u, '');
    const link = spokenAgreementSource(text);
    const cueStart = /^从(明天|后天|\d{4}[-年]\d{1,2}[-月]\d{1,2}日?)(?:开始|起|生效)/u.exec(original);
    if (link)
        return link.state === 'ignore'
            ? []
            : [
                {
                    key: link.key,
                    cue: link.cue,
                    value: link.action,
                    quote: text,
                    kind: 'commitment',
                    mode: 'adapt',
                    ...(cueStart && { startDate: cueStart[1] }),
                },
            ];
    if (questions.test(text)) {
        // An explicit script may quote the assistant's future question. A
        // question addressed to the assistant still cannot establish a rule.
        const rule = spokenAgreement(original);
        return rule &&
            /[“「『"][^“”「」『"？?]{1,48}[？?][”」』"]$/u.test(rule.value) &&
            !/[？?]/u.test(original.slice(0, original.length - rule.value.length)) &&
            realizeConversationAct(rule.value)
            ? [rule]
            : [];
    }
    const s = original.replace(lead, '');
    if (/^(?:这次|这回|仅此一次|今天先|仅限今天|我希望你这次)/u.test(s))
        return [];
    const scheduled = s.match(/^从(明天|后天|\d{4}[-年]\d{1,2}[-月]\d{1,2}日?)(?:开始|起|生效)[，,：: ]*(.+)$/u);
    if (scheduled)
        return extractChinese(scheduled[2], canonical).map((f) => ({ ...f, startDate: scheduled[1] }));
    const direct = contract(s);
    if (direct)
        return [direct];
    const spoken = spokenAgreement(original);
    if (spoken)
        return [spoken];
    if (/^(?:当|如果|假如|等我|只要|要是|一旦)/u.test(s))
        return [];
    // Named scopes are separate keys; a scoped override cannot rewrite a
    // general preference. Requiring the scope on reads prevents spillover.
    const context = s.match(/^在([\p{L}\p{N} -]{1,35}?)(?:中|里|内)[，,]\s*(.+)$/u);
    const body = context ? context[2] : s;
    const identity = body.match(/^我(?:平时|现在|一直)?(?:住在|搬到了?)(.{1,45})$/u) ??
        body.match(/^我(?:平时|现在)?叫(.{1,18})$/u);
    if (identity && !context && !/[，,。；;]/u.test(body)) {
        const home = /住在|搬到/u.test(body);
        return [item(home ? 'location' : 'name', identity[1], home ? '住址' : '名字')];
    }
    const ownedName = body.match(/^我(?:家的|家|的)(.{1,22}?)(?:现在|原先)?(?:改叫|叫做|名叫|叫)(.{1,32})$/u);
    if (ownedName &&
        !context &&
        !/[，,。；;]/u.test(body) &&
        !/(?:名字|名称|称呼)$/u.test(ownedName[1])) {
        const owner = tidy(ownedName[1]);
        return [item((body.includes('原先') ? 'past/' : '') + owner + '的名字', ownedName[2], owner)];
    }
    // A transfer names two places. Only its destination replaces the
    // current location, under the same object key used for the original.
    const moved = !/[没未不想]|准备|打算|如果|可能|暂定|应该|请|计划|取消|撤回|听说|假如|别再|再把|原本|本来|需要/u.test(body) &&
        /^(?:刚?(?:整理|收拾)完(?:东西)?[，,])?我(?:后来|刚才|又)?把([\p{Script=Han}\d]{2,22}?)从[\p{Script=Han}\d]{1,24}?(?:(?:取|拿)出(?:来)?[，,])?(?:挪到|移到|放进|放到|放在|收进)了([\p{Script=Han}\d]{2,30})$/u.exec(body);
    const entity = moved ||
        (!/[，,。；;]/u.test(body) &&
            /^我把(.{1,32}?)(?:放在|放到|收在|收进|存放在|放进)了?(.{1,50})$/u.exec(body));
    if (entity &&
        !/从|拿出|取出|没|不想|准备|打算|如果|假如|别再/u.test(entity[1]) &&
        !/或者|还是|以后|的话|再把|然后|以便|之前|再放|再挪|了吗|不确定|没有|找不到|忘了|弄丢|撤回|取消|(?:时|时候)(?:是|已经|正好|刚好)/u.test(entity[2])) {
        const attr = tidy(entity[1]) + '的位置';
        return [
            item(context ? 'scope/' + normalized(context[1]) + '/' + canonical(attr) : canonical(attr), entity[2], tidy(entity[1])),
        ];
    }
    const named = body.match(/^我(?:给|为)(.{1,30}?)(?:取名|起名|命名)(?:为|叫)?(.{1,40})$/u);
    if (named && !/[，,。；;]/u.test(body)) {
        const attr = tidy(named[1]) + '的名字';
        return [
            item(context ? 'scope/' + normalized(context[1]) + '/' + canonical(attr) : canonical(attr), named[2], tidy(named[1])),
        ];
    }
    const pref = body.match(/^我(?:在)?([^，,。；;]{2,40}?)(?:的时候|时)[，,]?\s*(?:我)?(?:现在|以后|今后)?((?:更喜欢|更希望|习惯|偏好)(.{1,80})|(?:不再有|取消).{1,16})$/u);
    if (pref && (pref[3] || withdrawnPreference(pref[2]))) {
        const key = 'preference/' + normalized(pref[1]);
        return [
            item(context ? 'scope/' + normalized(context[1]) + '/' + key : key, pref[3] ?? pref[2], pref[1], {
                kind: 'preference',
                mode: 'adapt',
            }),
        ];
    }
    // Do not generalize a past-only or future-dated clause into current time.
    // A named starting date can be represented explicitly by the caller.
    if (/^(?:明天|下周|下个月|从明天|从下周|等过几天|如果以后)/u.test(body))
        return [];
    let lastField = '', lastPast = false;
    const found = new Map();
    for (const [index, segment] of body.split(/[，,。；;]/u).entries()) {
        let piece = segment.trim().replace(lead, '');
        if (!piece)
            continue;
        // An omitted subject can refer to the immediately preceding clause.
        // Once the speaker or topic changes, a later “而是…” belongs to that
        // new clause, even when it follows the user's own declaration.
        const previousField = lastField;
        const previousPast = lastPast;
        lastField = '';
        lastPast = false;
        // A previous statement must keep its historical interpretation. Bare
        // continuation words may inherit an attribute only within this message.
        let past = oldMarker.test(piece);
        piece = piece.replace(oldMarker, '');
        let field, value;
        if (possessive.test(piece)) {
            const rest = piece.replace(possessive, '');
            const negation = rest.match(/^(.{1,40}?)不是(.+)$/u);
            if (negation) {
                lastField = property(negation[1]);
                lastPast = false;
                continue;
            }
            const pair = attribute.exec(rest);
            if (!pair)
                continue;
            past ||= /(?:以前|之前|原先|原来|当初|最初|过去)$/u.test(pair[1]);
            field = property(pair[1]);
            value = pair[2];
        }
        else if (previousField) {
            const follow = new RegExp('^(?:后来|不过|其实)?(?:而是|' + change + ')(.+)$', 'u').exec(piece);
            if (!follow)
                continue;
            field = previousField;
            value = follow[1];
            if (previousPast && !past && !/(?:现在|目前|改|换|后来|其实|而是)/u.test(segment))
                continue;
        }
        else {
            // An attribute explicitly named in a correction does not need another
            // possessive ("更正一下，集合地点换成北门"). Ordinary third-party
            // assertions require the first-person form above.
            if (!/(?:更正|纠正|说错|改成|换成|改为|换到|改到|改用|调整为)/u.test(original) ||
                /^(?:他|她|别人|他们|她们|朋友|同事|如果|不是|从|而是)/u.test(piece))
                continue;
            const pair = attribute.exec(piece);
            // A speaker changing a habit has not named a profile field. Storing
            // "我" or "我就" as the key would merge unrelated changes in later turns.
            if (!pair || /^我(?:们)?(?:就|也|都|才|又)?$/u.test(pair[1]))
                continue;
            field = property(pair[1]);
            value = pair[2];
            // In a narrative, a short follow-up clause usually qualifies an object
            // named earlier. Do not turn it into an owner-wide field that hides
            // every prior mention, including the other attributes of that object.
            if (!/更正|纠正|说错/u.test(original) &&
                ((piece.includes('改用') && /照旧|不变|仍按|沿用|没[挪动换改]/u.test(body)) ||
                    (index > 0 && (field.length <= 4 || past || /[也则都]$/u.test(field))) ||
                    (/^\d{1,2}[:：]\d\d/u.test(value) && /[,，].{0,30}(?:分钟|小时|刻钟)/u.test(body))))
                continue;
        }
        if (!validField(field) || !value || /^(?:不是|不确定|可能|大概|也许|好像)/u.test(value))
            continue;
        // A relative shift depends on the original clock. Replacing that clock
        // with the delta would make its own premise disappear.
        if (/^(?:比原(?:定|来|计划)(?:时间)?|在此基础上)?(?:再|又)?(?:早|晚|推迟|提前|延后|推后)了?[零一二两三四五六七八九十百半\d]+(?:分钟|小时|刻钟)/u.test(value))
            continue;
        lastField = field;
        lastPast = past;
        const base = context
            ? 'scope/' + normalized(context[1]) + '/' + canonical(field)
            : canonical(field);
        const key = past ? 'past/' + base : base;
        found.set(key, item(key, value, field));
    }
    return [...found.values()];
}
export function contextualReplacement(text) {
    const s = text
        .trim()
        .replace(/[。！!]+$/u, '')
        .replace(lead, '');
    if (questions.test(s) || hasSecret.test(s) || quotedReport.test(s))
        return null;
    const match = s.match(/^(?:不是|不再(?:用|叫)|不用)(.{1,80}?)[，,]\s*(?:而是|是|换成|改成|改用|换用)(.{1,80})$/u) ?? s.match(/^从(.{1,80}?)(?:换成|改成|改为|改到|换到)(.{1,80})$/u);
    return match ? { old: tidy(match[1]), value: tidy(match[2]) } : null;
}
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
const ignored = new Set('我的 我们 你们 他们 她们 这个 那个 什么 怎么 哪个 哪里 现在 目前 原来 之前 以前 最初 上次 时候 记得 请问 能否 一下 还是 多少 已经 应该 有些'.split(' '));
export function contentWords(text) {
    if (!han.test(text))
        return [];
    return [...segmenter.segment(normalized(text))]
        .filter((t) => t.isWordLike && t.segment.length > 1 && !ignored.has(t.segment))
        .map((t) => t.segment);
}
// A description or indefinite group member does not identify an individual.
export function unnamedPerson(span, left = '') {
    return (/^(?:某人|有人|一人|别人|[左右]边|[前后]者|路人|[男女]生|失主|主人|寄件人|收件人|对方|本人|负责人|当事人)$/u.test(span) ||
        /^[一某那这][位名个]/u.test(span) ||
        /[一某那这][位名个]$/u.test(left));
}
// Requests for wording and requests for a value have different evidence
// requirements. A date, version, or another speaker must never silently
// resolve to the latest self-report.
export function requestsVerbatim(text) {
    return (typeof text === 'string' &&
        /原话|原句|逐字(?:复述|重复|引用)|一字不差/u.test(text) &&
        /[？?]|什么|怎么|怎样|请|复述|重复|引用|告诉我|给我/u.test(text) &&
        !/(?:别|不要|不用|不必|无需)(?:再)?(?:复述|重复|引用|给我|说)?(?:我的|那句|完整的?)?(?:原话|原句|逐字)/u.test(text));
}
const wordingTerms = /一字不差|一字不改|一字不漏|逐字|原封不动|完整|原话|原句|原文|原样|请问|请你|麻烦你|能不能|可以|能否|请|帮我|给我|告诉我|还记得|记得|复述|重复|引用|再说|再读|那一句|这一句|那句话|哪一句|那句|一句|原本|当时|上次|之前|以前|先前|曾经|过去|怎么|怎样|什么|提起|提到|提及|介绍|说过|说起|谈起|讲起|说的|关于|有关|那次|时候|是|说|讲|把|时|的|了|我|你|再|呢|吗|呀|啊|一下/gu;
const wordingAliases = new Map([
    ['name', ['名字', '姓名', '称呼']],
    ['editor', ['编辑器']],
    ['timezone', ['时区']],
    ['location', ['住址', '所在地']],
    ['language', ['语言']],
]);
export function matchesVerbatimField(text, key) {
    if (!requestsVerbatim(text) ||
        typeof key !== 'string' ||
        key.includes('/') ||
        /假设|例如|转述|别人|他|她|你(?:自己)?的|(?:同事|朋友|家人|父母|妈妈|爸爸|邻居|室友|同学|老师)(?:的|说|讲|介绍)|不要|不准|别提|别用/u.test(text))
        return false;
    return [key, ...(wordingAliases.get(key) ?? [])].some((label) => label.length >= 2 &&
        text.includes(label) &&
        !text
            .replaceAll(label, '')
            .replace(wordingTerms, '')
            .replace(/[\p{P}\s]/gu, ''));
}
export function verbatimTopic(text) {
    if (!requestsVerbatim(text))
        return '';
    const topic = text.replace(wordingTerms, '').replace(/[\p{P}\s]/gu, '');
    return topic.length >= 2 && topic.length <= 32 && matchesVerbatimField(text, topic) ? topic : '';
}
// Accept one attributable, short assignment and its actual terminal marks.
// This is intentionally stricter than extracting a field from the source.
export function personalFieldSentence(source, key, value) {
    if (typeof source !== 'string' ||
        typeof value !== 'string' ||
        !value ||
        source.length > 160 ||
        /[\r\n]/u.test(source) ||
        /[，,；;。！？!?：:、]|我|他|她|同时|另外|而且|并且|不过|但是|顺便/u.test(value))
        return false;
    const sentence = source.replace(/[。！!.]+$/u, '');
    if (/[，,；;。！？!?：:、]/u.test(sentence))
        return false;
    const forms = [value, '“' + value + '”', '「' + value + '」', '《' + value + '》'];
    const assigned = forms.find((form) => sentence.endsWith(form));
    if (!assigned)
        return false;
    const head = sentence.slice(0, -assigned.length);
    if (key === 'name' && /^(?:我叫|我的名字叫|我的名字是)$/u.test(head))
        return true;
    return [key, ...(wordingAliases.get(key) ?? [])].some((label) => {
        const at = head.lastIndexOf(label);
        return (at >= 0 &&
            /^我(?:自己)?(?:平时|通常|常用|日常|惯用|目前|现在)?的?$/u.test(head.slice(0, at)) &&
            /^(?:是|为|叫|叫作|叫做|名叫|用的是|选的是|定为|设为)[^\S\r\n]*$/u.test(head.slice(at + label.length)));
    });
}
export function chineseVersion(text) {
    if (!han.test(text) || !/[?？]|什么|哪[个里种]|多少|还记得|告诉我/u.test(text))
        return 'current';
    if (/最初|最早|一开始|刚开始/u.test(text))
        return 'first';
    if (requestsVerbatim(text) &&
        !/(?:更[改换]|修改|改动|改|换)(?:之|以)?前|上一个|原先|原来|曾经用/u.test(text))
        return 'current';
    if (/(?:更[改换]|修改|改动|改|换)(?:之|以)?前|上一个|原先|原来|从前|曾经用|以前(?:的|我|用)|之前(?:的|我用)|过去(?:的|我用)/u.test(text) &&
        !/现在|目前|如今|最新/u.test(text))
        return 'previous';
    return 'current';
}
export function offScene(text) {
    return /还没|尚未|并未|不打算|不是真的|要是|假如|假设|转述|举例|别人(?:在|说|刚)|(?:同事|朋友|他|她)(?:已经|刚刚|刚才|正|正在|刚)?(?:在|到|去|说|发来|提到)|我(?:只是|是在)?(?:旁观|转述|举例|打个比方)/u.test(text);
}
// Resolve explicit calendar-day boundaries on the writing user's clock. A
// supplied IANA zone overrides the local process zone. Preserve historical
// knowledge time separately in the engine's recorded timestamp.
export function effectiveMidnight(spec, at, timeZone) {
    const format = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    });
    const local = (instant) => Object.fromEntries(format
        .formatToParts(instant)
        .filter((p) => p.type !== 'literal')
        .map((p) => [p.type, Number(p.value)]));
    const today = local(at);
    let desired;
    if (spec === '明天' || spec === '后天')
        desired = Date.UTC(today.year, today.month - 1, today.day + (spec === '明天' ? 1 : 2));
    else {
        const d = /^(\d{4})[-年](\d{1,2})[-月](\d{1,2})日?$/u.exec(spec);
        if (!d)
            return null;
        desired = Date.UTC(+d[1], +d[2] - 1, +d[3]);
        const check = new Date(desired);
        if (check.getUTCMonth() !== +d[2] - 1 || check.getUTCDate() !== +d[3])
            return null;
    }
    let instant = desired;
    for (let i = 0; i < 4; i++) {
        const p = local(instant);
        const shift = desired - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        if (!shift)
            return instant;
        instant += shift;
    }
    return null;
}
// A bridge is a request to inspect possible connections, never permission
// to add an unselected source or to treat an inference as a recorded fact.
export function reasoningTask(q) {
    if (/逐字|原话|翻译|转述|比较|为什么|分别|几号|(?:星期|周|礼拜)几(?!几点)|哪天|几月|几年|解释|凭据/u.test(q))
        return;
    if (/几点|何时|什么时候/u.test(q))
        return 'time';
    if (/多久|多长时间|时间有多长|(?:多少|几)(?:分钟|小时|个小时)/u.test(q))
        return 'duration';
    if (/多少|几公里|几[次天周杯瓶页箱张个分钟时人位名岁斤克份颗棵盒本盘件支袋块幅枚辆组只包趟轮双套筐桶排捆卷层桌节元米条根盏盆枝罐册]/u.test(q))
        return 'quantity';
    if (/谁|哪位|姓名|本名|姓什么|叫什么全名|名字怎么写|(?:的人|同事|朋友|同学|室友|老师|师傅|孩子|队员|同伴|邻居|家长|那位|队友|演员|选手|志愿者|负责人).{0,3}叫什么/u.test(q))
        return 'identity';
}
