import { fold, optOut, reported, stop, uncertain, unquote } from './grounding-grammar.js';
const historical = /更换前|改(?:动|名)?之?前|换之?前|上一个|以前|之前|原先|原来|当初|最初|过去|曾经/u;
const temporalWords = /更换前|改(?:动|名)?之?前|换之?前|上一个|以前|之前|原先|原来|当初|最初|过去|曾经|目前|现在|如今|最新/gu;
const oneTime = /(?:昨天|今天|明天|上周|下周|这一次|这次|仅在|只在|只有|仅限|周[一二三四五六日天]|\d{1,4}[年月日])/u;
const present = /目前|现在|如今|最新/u;
function cleanNoun(s) {
    return fold(s.replace(temporalWords, ''))
        .replace(/^(?:关于|请问|你(?:还)?记得|还记得|告诉我|请告诉我)/u, '')
        .replace(/^(?:我(?:自己|们)?的|咱们的)/u, '')
        .replace(/^(?:那个|这把|那把|这张|那张|这台|那台)/u, '')
        .replace(/的$/u, '');
}
const attributes = [
    [
        'location',
        /(?:存放位置|放置地点|收纳位置|存放地点|具体位置|所在位置|位置|地址|地点|住址|所在地)$/u,
    ],
    ['name', /(?:名字|名称|姓名|称呼)$/u],
    ['color', /(?:颜色|色彩)$/u],
    ['quantity', /(?:数量|人数|总数|次数|份数|个数|上限|下限|容量)$/u],
    ['time', /(?:开始时间|结束时间|时间|时刻|日期|生日|时区)$/u],
    ['amount', /(?:预算|金额|费用|价格|单价)$/u],
    ['code', /(?:编号|号码|型号|版本|代号|座号)$/u],
];
const aliases = new Map([
    ['timezone', '时区'],
    ['name', '姓名'],
    ['editor', '编辑器'],
    ['language', '语言'],
    ['location', '住址'],
]);
function describe(field, implied) {
    const key = cleanNoun(aliases.get(field) ?? field);
    if (!key || key.length > 60)
        return null;
    if (implied)
        return { entity: key, relation: implied, key };
    for (const [relation, re] of attributes) {
        const part = re.exec(key);
        if (part)
            return { entity: key.slice(0, part.index).replace(/的$/u, ''), relation, key };
    }
    return { entity: key, relation: 'field', key };
}
function questionFrame(text) {
    if (typeof text !== 'string' ||
        !text.trim() ||
        text.length > 220 ||
        !/\p{Script=Han}/u.test(text) ||
        stop.test(text) ||
        optOut.test(text) ||
        reported.test(text) ||
        /为什么|为何|如果|还是|是否|分别|一共.{0,5}和|应不应该|能不能|可不可以|[他她你]们?的/u.test(text))
        return null;
    text = text.replace(/([？?])\s*(?:请)?(?:只|仅)(?:回答|给出)(?:名称|名字|颜色|数值|编号|地点|时间|答案|原值)[。！!]?$/u, '$1');
    const past = historical.test(text);
    if (past && present.test(text))
        return null; // Compound comparison needs a reader.
    const s = text
        .trim()
        .replace(/[?？。！!]+$/u, '')
        .replace(/(?:来着|呢|啊|呀|嘛)$/u, '')
        .replace(/^(?:请问|麻烦问一下|还记得|你(?:还)?记得|请告诉我|告诉我)[，,：: ]*/u, '')
        .replace(temporalWords, '')
        .trim();
    const rel = [
        [
            'location',
            /^(.+?)(?:被我|是我|我)?(?:存放|收纳|收藏|收|放|搁|藏|摆|装|存|放置|位于|在)(?:了|的)?(?:在|到|进)?(?:了)?(?:哪里|哪儿|哪个地方|什么地方|哪个位置|哪)了?$/u,
        ],
        [
            'name',
            /^(.+?)(?:是)?(?:叫(?:做|作)?|取名(?:叫|为)?|该怎么称呼)(?:什么(?:名字)?|啥(?:名字)?)$/u,
        ],
        ['color', /^(.+?)(?:是|用|选|刷|涂)(?:什么|哪种)(?:颜色|色)$/u],
    ];
    for (const [kind, re] of rel) {
        const m = re.exec(s);
        if (m) {
            const original = describe(m[1]);
            if (!original)
                return null;
            const frame = original.relation === kind ? original : describe(m[1], kind);
            return frame ? { ...frame, past } : null;
        }
    }
    const m = /^(.{1,70}?)(?:到底|具体)?(?:是|为|叫|用|选|有|定在)?(?:什么|啥|多少|几点|几号|哪一天|哪里|哪儿|哪一?[种间个位份条款台本张号天座组家])$/u.exec(s);
    if (!m)
        return null;
    const frame = describe(m[1]);
    if (!frame)
        return null;
    // Bare entity plus a new dimension ("纸箱有几扇窗") cannot borrow its
    // name, identifier or location. Require the requested dimension on the key.
    if (/几点|几号|哪一天$/u.test(s) && !['time', 'code'].includes(frame.relation))
        return null;
    if (/多少$/u.test(s) && !['quantity', 'amount', 'code', 'time'].includes(frame.relation))
        return null;
    return frame ? { ...frame, past } : null;
}
function sameField(a, b) {
    if (!a || !b)
        return false;
    if (a.relation !== b.relation)
        return false;
    if (a.entity !== b.entity)
        return false;
    // "开始时间" and "结束时间" refer to different attributes of one entity.
    if (a.relation === 'time' ||
        a.relation === 'code' ||
        a.relation === 'amount' ||
        a.relation === 'quantity')
        return a.key === b.key;
    return true;
}
function admissibleValue(value) {
    return (value &&
        value.length <= 80 &&
        !stop.test(value) &&
        !uncertain.test(value) &&
        !/[，,；;。！？!?]/u.test(value) &&
        !/^(?:不确定|不记得|不要|别把|请你|你要|你必须)/u.test(value));
}
const movedTime = /改到|换到|调整到/u;
const simpleTime = /^(?:(?:周|星期|礼拜)[一二三四五六日天]|(?:上午|下午|晚上|早上)?(?:[零一二三四五六七八九十两\d]{1,3}点半?|\d{1,2}:\d{2}))$/u;
export function unresolvedChange(source) {
    if (typeof source !== 'string')
        return true;
    const start = source.search(/[，,。；;！!]/u);
    if (start < 0)
        return false;
    const tail = source.slice(start + 1);
    if (/取消|撤销|撤回|作废|失效|不再|不算数|[说记写数弄]错|改期|重新(?:定|选|安排)|尚未确定|待定/u.test(tail))
        return true;
    if (/改|换|调整|移到|挪到/u.test(tail) &&
        (uncertain.test(source) ||
            reported.test(source) ||
            /[?？]|打算|计划|准备|建议|暂定|考虑|还是|或者|并未|没(?:有)?[改换]|尚未|未定/u.test(tail)))
        return true;
    if (!movedTime.test(tail))
        return false;
    // A move can affect the venue instead of the time. Require one clear
    // time replacement immediately following a named time assertion.
    const change = /^(?:后来|现在|目前)?(?:改到|换到|调整到)了?(.+?)了?[。.]?$/u.exec(tail.trim());
    return (!change ||
        !simpleTime.test(change[1]) ||
        !/(?:时间|时刻|日期)(?:原来|以前|原先)?是/u.test(source.slice(0, start)));
}
function parseSource(text) {
    if (typeof text !== 'string' ||
        !text.trim() ||
        text.length > 480 ||
        stop.test(text) ||
        reported.test(text) ||
        uncertain.test(text) ||
        /[？?]|例如|仅限|只限|前提|仅在|只在|在.{1,20}(?:时|里|中)[，,]|(?:时候|情况下)[，,]|我看到.{0,8}写着|我在.{0,8}(?:看到|听到)|(?:清单|网页|截图|模板|日志)上(?:写|说)/u.test(text))
        return [];
    let frame = null;
    const claims = [];
    for (const clause of text.replace(/[。！!]+$/u, '').split(/[。！!，,；;]/u)) {
        let s = clause.trim();
        if (!s)
            continue;
        if (/^(?:除了|只在|仅在|但如果|除外|例外|前提)/u.test(s))
            return [];
        let phase = historical.test(s) ? 'past' : 'current';
        s = s
            .replace(temporalWords, '')
            .replace(/^(?:其实|顺便说一下|更正一下|说错了|后来|不过)/u, '')
            .trim();
        const predicate = s.search(/(?:是|在|改成|改为|换成|改到|换到|调整到|移到|挪到|叫|收进)/u);
        const topic = predicate < 0 ? s : s.slice(0, predicate);
        if (oneTime.test(topic)) {
            frame = null;
            continue;
        }
        const oldAndNew = /^(?:我的)?(.{1,45}?)从(.{1,50}?)(?:改成|改为|换成|换为)(.{1,50})$/u.exec(s);
        if (oldAndNew) {
            frame = describe(oldAndNew[1]);
            for (const [i, when] of [
                [2, 'past'],
                [3, 'current'],
            ])
                if (frame && admissibleValue(oldAndNew[i]))
                    claims.push({ ...frame, phase: when, value: unquote(oldAndNew[i]) });
            continue;
        }
        const location = /^(?:我(?:已经)?(?:把|将)|我的)?(.{1,40}?)(?:被我|我)?(?:放回|放|摆|收|搁|藏|存放|存|装|收纳|放置)(?:了)?(?:在|到|进)(?:了)?(.{1,80})$/u.exec(s) ?? /^(?:我的)?(.{1,40}?)(?:一直)?在(.{1,80})$/u.exec(s);
        const field = /^(?:我的|咱们的|我们的)?(.{1,40}?)(不是|改成了?|改为了?|换成了?|设为|定为|是|叫做|名叫|叫)(.{1,80})$/u.exec(s);
        const continuation = /^(不是|而是|是在|是|(?:改成|改为|换成|改到|换到|调整到|移到|挪到)了?|改放在|放在|收在|在)(.{1,80})$/u.exec(s);
        let value;
        if (frame && continuation) {
            value = continuation[2];
            if (movedTime.test(continuation[1]))
                value = value.replace(/了$/u, '');
            if (continuation[1] === '不是')
                phase = 'denied';
            else if (/后来/u.test(clause) || /^(?:改|换|调整|挪|移)/u.test(continuation[1])) {
                for (const c of claims)
                    if (c.phase === 'current' && sameField(c, frame))
                        c.phase = 'past';
            }
        }
        else if (location) {
            frame = describe(location[1], 'location');
            value = location[2];
        }
        else if (field) {
            frame = describe(field[1], /叫/u.test(field[2]) ? 'name' : null);
            value = field[3];
            if (field[2] === '不是')
                phase = 'denied';
        }
        else {
            frame = null;
            continue;
        }
        if (frame?.relation === 'location')
            value = value.replace(/^(?:放在|摆在|收在|在)/u, '');
        if (!frame || !admissibleValue(value)) {
            frame = null;
            continue;
        }
        if (phase === 'denied') {
            for (const c of claims)
                if (c.phase === 'current' && sameField(c, frame) && fold(c.value) === fold(value))
                    c.phase = 'denied';
        }
        claims.push({ ...frame, value: unquote(value), phase });
    }
    return claims;
}
// Parse a first-person object assignment as (scene, actor, predicate, value).
// Other actors' values are negative alternatives, never support for the user.
const actionPattern = '(?:演奏|使用|佩戴|携带|负责|拿|提|拎|举|带|穿|戴|选|用|喝|吃|敲|吹|弹|读|练|装)';
const adverbs = '(?:当时|平时|通常|一般|一直|经常|常常|常|通常会|会|负责|主要|自己|亲自|当天|总是)*';
const actionQuestion = new RegExp('我' +
    adverbs +
    '(' +
    actionPattern +
    ')(?:着|了|过|的)?(?:是|的)?(?:哪一?[件把盏本样种个套只张支款台项门位]?|什么|啥)(.{0,10})$', 'u');
const assignment = new RegExp('^(.*?)' + adverbs + '(' + actionPattern + ')(?:着|了|的)?(?:是|的|这)?(.{1,36})$', 'u');
const categories = [
    { kind: 'drink', name: '饮品', label: /冷热饮|热饮|冷饮|饮料|饮品|茶饮|饮的|喝的/u },
    { kind: 'food', name: '食物', label: /食物|食品|菜品|点心|主食|吃的/u },
    { kind: 'tool', name: '工具', label: /工具|器材|器具|设备|用具/u },
    { kind: 'instrument', name: '乐器', label: /乐器/u },
    { kind: 'activity', name: '活动', label: /活动|运动|项目/u },
];
const wordBreak = new Intl.Segmenter('zh', { granularity: 'word' });
const sceneGrammar = new Set('平时 通常 一般 当时 那次 那天 那晚 那场 这场 那个 这个 那一 之前 以前 之后 分工 负责 当天 原来 究竟 到底 具体 记得 参加 一起 我们 上面 里面 哪次 常用 什么'.split(' '));
function fitsScene(prefix, source) {
    const meaningful = [...wordBreak.segment(prefix)]
        .filter((x) => x.isWordLike &&
        !sceneGrammar.has(x.segment) &&
        !/^[在的时那这当是里中上和与跟去到所了]$/u.test(x.segment))
        .map((x) => x.segment);
    const words = meaningful;
    if (!words.length)
        return (!/^(?:在|上次|那次|那天|当.{1,15}时)/u.test(source) || /通常|平时|总是|常用/u.test(source));
    const distinctAnchor = words.some((w) => w.length > 1 && source.includes(w)) ||
        words.some((w, i) => i > 0 && prefix.includes(words[i - 1] + w) && source.includes(words[i - 1] + w));
    if (!distinctAnchor)
        return false;
    // A shared named feature may accompany a compound object such as 桶盖 vs
    // 桶身. A shared initial alone is never sufficient to select an episode.
    return words.every((w) => source.includes(w) ||
        (w.length === 2 && /[子儿身盖口面里中上]$/u.test(w) && source.includes(w[0])));
}
function personalObject(text, sources) {
    if (sources.length !== 1 ||
        !/我/u.test(text) ||
        !/[?？]|哪|什么|啥/u.test(text) ||
        !/\p{Script=Han}/u.test(text) ||
        stop.test(text) ||
        optOut.test(text) ||
        uncertain.test(text) ||
        reported.test(text) ||
        /分别|各自|比较|对比|我(?:和|跟|与)|谁|怎么|为什么|多[少大长重]|哪里|哪儿|(?:什么|啥)颜色|[他她你]们?的/u.test(text) ||
        historical.test(text))
        return null;
    const source = sources[0];
    if (typeof source !== 'string' ||
        source.length > 480 ||
        stop.test(source) ||
        uncertain.test(source) ||
        /听说|转述|转发|别人说|举例|例如|有人说|[「“『"]|(?:朋友|同事|老师|他|她)(?:说|告诉)|不是|不再|改用|换成|除非|只在|仅限|[？?]/u.test(source) ||
        historical.test(source))
        return null;
    const q = text
        .trim()
        .replace(/[?？。！!]+$/u, '')
        .replace(/(?:来着|呢|呀)$/u, '');
    // Keep a scene inside the question's first-person phrase in the join, too.
    const internal = /我(?:在|去)(.{1,24}?)(?:时(?:候)?|期间|当中|那天|那晚|的时候)[，,]?/u.exec(q);
    const normalized = internal ? q.replace(internal[0], '我') : q;
    const m = actionQuestion.exec(normalized);
    const category = categories.find((c) => c.label.test(q)) ??
        (m?.[1] === '喝' ? categories[0] : m?.[1] === '吃' ? categories[1] : null);
    if (!m && !(category && /(?:是|叫|叫作|叫做)(?:什么|啥|哪一?[样款个件项种])$/u.test(normalized)))
        return null;
    if (m?.[2] &&
        m[2] !== category?.label.exec(m[2])?.[0] &&
        /颜?色|材[质料]|尺寸|型号|价格|重量|牌子|品牌|数量|时间|位置|好|合适/u.test(m[2]))
        return null;
    const prefix = q.slice(0, q.lastIndexOf('我')) + (internal?.[1] ?? '');
    // Disallow a switch in subject, or implicit comparison after 我.
    const ownerQ = q.slice(q.lastIndexOf('我'));
    if (/^我(?:的)?(?:朋友|同事|弟弟|妹妹|同学|老师)|^我(?:让|问|替|帮)|[与和跟]/u.test(ownerQ))
        return null;
    const clauses = source
        .split(/[，,；;。！!]/u)
        .map((s) => s.trim())
        .filter(Boolean);
    const self = [], others = [], labels = new Set(), selfClauses = [];
    for (const clause of clauses) {
        const person = clause.indexOf('我');
        const mine = person >= 0 &&
            !/(?:帮|替|让|问|比|告诉|听|托|教|说|和|跟|与)$/u.test(clause.slice(0, person));
        const phrase = mine ? clause.slice(person + 1) : clause;
        if (mine &&
            /^们|^(?:的)?(?:朋友|同事|弟弟|妹妹|老师|邻居|同学)|^(?:让|请|托|替|帮)/u.test(phrase))
            continue;
        let value;
        if (category && mine) {
            const split = phrase.match(/^(.{1,65}?)(?:是|叫作|叫做|选的是)(.{1,36})$/u);
            const label = split && category.label.exec(split[1]);
            if (label &&
                split[1].endsWith(label[0]) &&
                !/(?:别人|他|她|同事|弟弟|妹妹|朋友)/u.test(split[1])) {
                value = split[2];
                labels.add(label[0]);
                labels.add(category.name);
            }
        }
        if (!value && m) {
            const a = assignment.exec(phrase);
            if (!a || a[2] !== m[1])
                continue;
            if (mine && a[1])
                continue;
            if (!mine &&
                (!a[1] || a[1].length > 8 || /后来|接着|然后|之后|另外|还|改|我|也|首先/u.test(a[1])))
                continue;
            value = a[3];
            // A concrete object noun in the question must also identify the value.
            // Bare classifiers, e.g. 哪一件, don't introduce another attribute.
            if (m[2] && !value.includes(m[2])) {
                const impliedClass = (category?.kind === 'drink' && a[2] === '喝') ||
                    (category?.kind === 'food' && a[2] === '吃');
                if (!impliedClass || !category.label.test(m[2]))
                    continue;
            }
        }
        if (!value ||
            !admissibleValue(value) ||
            /的(?:颜色|位置|型号)|(?:给|替|帮|叫)(?:他|她)|或(?:者)?|以及|分别|不(?:是|用|选)|(?:和|与|、).+/u.test(value))
            continue;
        (mine ? self : others).push(unquote(value));
        if (mine)
            selfClauses.push(clause);
    }
    const distinct = [...new Set(self)];
    const descriptive = clauses.filter((c) => !assignment.test(c) && !/我|他|她|(?:那天|那晚|当时|期间|活动时).{1,20}(?:是|负责)/u.test(c));
    if (distinct.length !== 1 ||
        !selfClauses.some((c) => fitsScene(prefix, [c, ...descriptive].join('，'))))
        return null;
    // Single-actor free verb phrases need a category assignment or a matching
    // explicit scene. A broad verb by itself is too weak to answer a question.
    if (!others.length && !labels.size && !prefix.trim())
        return null;
    const [value] = distinct;
    if (labels.has(value))
        return null;
    return {
        kind: 'fact',
        certainty: 'direct',
        relation: 'personal_object',
        key: null,
        value,
        answer: value + '。',
        predicate: m?.[1] ?? '',
        otherValues: [...new Set(others.filter((v) => v !== value))],
        genericLabels: [...labels],
        obsolete: [],
        mayReplace: ['abstention', 'other_actor_value', 'uninformative_category'],
    };
}
export function factAnswer(text, data) {
    const memory = data.memory;
    const raw = typeof memory === 'string';
    if (!raw && data.items?.length !== 1)
        return null;
    const item = raw ? null : data.items?.[0];
    if (item &&
        (item.action !== 'explicit' || !item.evidence?.some((e) => typeof e?.id === 'string' && e.id)))
        return null;
    const episode = item?.kind === 'episode' || item?.key?.startsWith('episode/');
    const sources = raw
        ? [memory]
        : episode && item
            ? [item.value]
            : (item?.evidence ?? []).map((e) => e.quote ?? e.text).filter((s) => !!s);
    // An omitted subject can withdraw the preceding assertion. Veto before
    // considering either a source phrase or the item's previously stored value.
    if (sources.some(unresolvedChange))
        return null;
    const personal = personalObject(text, sources);
    if (personal &&
        (raw ||
            episode ||
            (item &&
                typeof item.value === 'string' &&
                !['previous', 'first'].includes(item.version ?? '') &&
                !item.key?.startsWith('past/') &&
                (!item.key?.startsWith('scope/') || text.includes(item.key.split('/')[1])) &&
                fold(personal.value) === fold(item.value))))
        return personal;
    const query = questionFrame(text);
    if (!query)
        return null;
    const claims = sources.flatMap(parseSource).filter((c) => sameField(query, c));
    const expectedPhase = query.past ? 'past' : 'current';
    const values = new Set(claims.filter((c) => c.phase === expectedPhase).map((c) => c.value));
    if (item && !episode) {
        let key = String(item.key ?? '');
        if (!key.startsWith('scope/') &&
            sources.some((s) => /仅限|只限|前提|仅在|只在|如果|除非/u.test(s)))
            return null;
        const historicallySelected = item.version === 'previous' || item.version === 'first' || key.startsWith('past/');
        key = key.replace(/^past\//u, '');
        if (key.startsWith('scope/')) {
            const [, scope, ...rest] = key.split('/');
            if (!text.includes(scope))
                return null;
            key = rest.join('/');
        }
        if (sameField(query, describe(key)) &&
            historicallySelected === query.past &&
            admissibleValue(item.value))
            values.add(item.value);
    }
    if (values.size !== 1)
        return null;
    const [value] = values;
    const obsolete = [
        ...new Set(claims.filter((c) => c.phase !== expectedPhase && c.value !== value).map((c) => c.value)),
    ];
    const answer = query.relation === 'location' ? '在' + value + '。' : value + '。';
    return {
        kind: 'fact',
        certainty: 'direct',
        key: query.key,
        relation: query.relation,
        value,
        obsolete,
        answer,
        mayReplace: ['abstention', 'known_stale_value', 'explicit_negation', 'incompatible_identifier'],
    };
}
export function matchesOtherObject(asserted, candidate) {
    const value = asserted.replace(new RegExp('^(?:我|你)' + adverbs + '(?:' + (candidate.predicate || actionPattern) + ')(?:的)?(?:是)?', 'u'), '');
    return [...(candidate.otherValues ?? []), ...(candidate.genericLabels ?? [])].some((other) => fold(other) === fold(value));
}
