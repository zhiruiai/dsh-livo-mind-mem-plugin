const answerForms = [
    [/哪一年|哪年|何年|什么年份|什么年代/u, /(?:\d{2,4}|[〇零一二三四五六七八九十百千]{2,})年代?/u],
    [
        /何时|什么时候|哪一天|哪天|什么时间|几月/u,
        /\d+\s*[年月日时点]|[上下]午|[一二三四五六七八九十]+月/u,
    ],
    [
        /多少|几(?:个|人|岁|次|种|米|万|年)|多[长高远重]/u,
        /\d|[零一两二三四五六七八九十百千万亿]+[个年人种次岁米万亿]/u,
    ],
    [/为何|为什么|什么原因/u, /因[为此而]|由于|所以|导致|造成|缘于/u],
    [/英文|英语|外文|拉丁/u, /[a-z]{2,}/iu],
];
function terms(text) {
    const single = new Set(), pairs = new Set();
    for (const [run] of text
        .normalize('NFKC')
        .toLowerCase()
        .matchAll(/\p{Script=Han}+|[a-z0-9]+/gu)) {
        if (/^[a-z0-9]/u.test(run)) {
            single.add(run);
            pairs.add(run);
            continue;
        }
        const chars = [...run];
        for (let i = 0; i < chars.length; i++) {
            single.add(chars[i]);
            if (i)
                pairs.add(chars[i - 1] + chars[i]);
        }
    }
    return [single, pairs];
}
// A role belongs to the named person. Two people attending the same event
// do not establish a relationship, and a speaker's own job is not a friend's.
const profileQuestion = /(?:什么|何种?|怎样的)关系|关系(?:是什么|是[?？])|身份|^谁是|是谁|职业|年龄|几岁|国籍|爱好|兴趣是什么|外貌|性格|从事|擅长|所在行业/u;
const incident = /影响|变化|改变|进展|提到|谈论|经历|建立|变成|发生|发展|这次|那次|如何|为什么|过程中|吗[？?]?$/u;
const relationship = /^(?:我是([\p{Script=Han}·]{2,8})[，,。])?([\p{Script=Han}·]{2,8}?)是(我|[\p{Script=Han}·]{2,8})的([\p{Script=Han}]{2,8})[，,。；;！!]?$/u;
function roleSupport(query, value) {
    const clause = value.split(/[。；;！!]/u, 1)[0];
    const m = relationship.exec(clause);
    if (!m)
        return 0;
    const [, speaker, person, pronoun, role] = m;
    const owner = pronoun === '我' ? (speaker ?? '我') : pronoun;
    const named = query.includes(person);
    if (named && query.includes(owner))
        return 0.38;
    if (query.includes(owner) && query.includes(role))
        return 0.32;
    if (!named)
        return 0;
    return /(?:职业|身份|年龄|几岁|国籍|爱好|兴趣|性格|外貌|是谁|从事|擅长)/u.test(query) ? 0.2 : 0;
}
/** Rank eligible Chinese prose. Adjacent evidence may resolve an omitted subject,
 * but it cannot make a row below the caller's semantic floor eligible. */
export function rankChineseSources(query, matches, sources) {
    if (sources.size < 12 || matches.length < 2)
        return;
    const entries = [...sources];
    const speaker = /^[\p{Script=Han}·]{1,12}[：:]/u;
    if (entries.filter(([, r]) => r.dialogue || (r.value.length >= 16 && !speaker.test(r.value)))
        .length <
        entries.length / 2)
        return;
    const queryTerms = terms(query.slice(0, 800));
    const normalized = entries.map(([, r]) => r.value.normalize('NFKC').toLowerCase());
    const positions = new Map(entries.map(([key], i) => [key, i]));
    const sparse = queryTerms.map((features) => {
        const scores = new Float64Array(entries.length);
        for (const term of features) {
            const hits = [];
            for (let i = 0; i < normalized.length; i++)
                if (normalized[i].includes(term))
                    hits.push(i);
            if (!hits.length)
                continue;
            const idf = Math.log1p((entries.length - hits.length + 0.5) / (hits.length + 0.5));
            for (const i of hits)
                scores[i] += idf;
        }
        const max = scores.reduce((a, b) => Math.max(a, b), 0);
        return max ? scores.map((score) => score / max) : scores;
    });
    const forms = answerForms.filter(([prompt]) => prompt.test(query)).map(([, answer]) => answer);
    const profile = profileQuestion.test(query) && !incident.test(query);
    const dense = new Map(matches.map((row) => [row.key, row.denseScore]));
    const scores = new Map();
    for (const row of matches) {
        const i = positions.get(row.key);
        const source = entries[i][1];
        let neighbour = row.denseScore;
        for (const j of [i - 1, i + 1]) {
            const other = entries[j];
            if (other &&
                !source.dialogue &&
                !other[1].dialogue &&
                Math.abs(other[1].at - source.at) <= 120_000) {
                neighbour = Math.max(neighbour, dense.get(other[0]) ?? row.denseScore);
            }
        }
        const form = Number(forms.some((pattern) => pattern.test(normalized[i])));
        scores.set(row.key, row.denseScore +
            0.35 * sparse[0][i] +
            0.15 * sparse[1][i] +
            0.75 * (neighbour - row.denseScore) +
            0.12 * form +
            (profile && !source.dialogue ? roleSupport(query, source.value) : 0));
    }
    return [...matches].sort((a, b) => scores.get(b.key) - scores.get(a.key));
}
