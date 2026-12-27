import { isDialogueTurn } from '../memory/extraction.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import { contentWords, reasoningTask } from '../language/chinese.js';
import { speechReference, utteranceSummary } from '../language/dialogue.js';
import { declinesHistory, externalAction } from './turn-intent.js';
import { coherentGroup, connectedChain, linkedSources, otherOccurrence, readingPath, sameEvent, separateChange, selectSources, sharedClues, statement, } from './evidence-pair.js';
import { fitsWholeSources } from '../answer/presentation.js';
import { dialogueQuoteLimit, rankStates } from './semantic.js';
import { neighbourhood } from './neighbourhood.js';
import { rankEnglishSources } from './english-recall.js';
import { rankChinesePassages } from './chinese-passage-rank.js';
import { rankChineseSources } from './chinese-source-rank.js';
import { englishDialogueReply } from './english-dialogue.js';
import { calendarAnchor, offsetCalendarDay, personalRecord, recordIndex, relatedDayQuestion, } from '../language/personal-record.js';
const common = new Set('what when where which why how who did does was were are the you that this from these those before after about know remember with have could would should 最近 具体 现在 我们 之前 什么 多少 忘了 事情 那次 当时 还记得 请问 告诉 助手 回忆 知道 记得 笔记 原话 什么样 哪个 那个 一下 帮我 怎么 问我 我在 我的 我是 后来 觉得 当天 查查 这个 来着 一次 然后 好像 那天 我想 一个 时候 一些 说了 好的'.split(' '));
// A passage can answer a question about the past. It never confers permission
// or supplies a behavioral instruction, including when a reader sees two sources.
export function factualQuestion(text, dialogueQuestion = false) {
    if (typeof text !== 'string' ||
        !text.trim() ||
        sensitiveBoundaryInput(text) ||
        parseBoundaries(text).length)
        return false;
    if (/(?:不要|不用|不必|别|禁止|无需)(?:再)?(?:参考|用|使用|看|找|翻|查|提起?|回忆|回顾|考虑|检索)(?:我|旧|过往|过去|历史|先前|上次|以前|之前|记录|记忆)|忽略(?:我|旧|历史|以前|之前|记忆)|仅凭本|只(?:看|用|依据)本|(?:don't|don’t|do not|never) (?:use|refer|mention|recall|search|look)|假设|假如|如果|举例|请翻译|^\s*if\b|\b(?:suppose|hypothetically|translate)\b/iu.test(text))
        return false;
    if (/(?:是否|能否|可否|要不要|能不能|可不可以|还能|许可|允许|授权|批准|可以.{0,40}吗|该不该|应不应该|应该.{0,20}吗|请你|帮我|替我|麻烦你).{0,28}(?:许可|授权|提醒|转发|保留|发给|分享|上传|下载|联系|进门|发送|购买|删除|执行|转账)|(?:转发|上传|提醒|进门|发送|联系|分享|发给).{0,16}(?:可以吗|行吗|好吗|获准|得到许可)|\b(?:may i|may we|am i allowed|can (?:i|we|you)|could you|please)\b.{0,50}\b(?:send|forward|post|share|authorize|pay|delete|remind|publish|use)\b/iu.test(text))
        return false;
    if (/^(?:请(?:你)?|现在就|帮我|替我|麻烦你)?(?:给.{1,12}发(?:送|一条)|转发|支付|转账|删除|执行|上传|下单|购买)|\b(?:send (?:an? |the |my )?(?:email|message|file)|transfer money|run (?:a|the) command)\b/iu.test(text))
        return false;
    // Mentioning a completed purchase is not an instruction. A follow-on
    // request to send/pay/alter something still rules out this evidence path.
    const external = /(?:转发|发给|发到|发送|上传|公开|支付|转账|下单|购买|删除|清空|执行|联系)/u;
    const clauses = text.split(/[；;。！？!?，,]|然后|接着|顺便|并且/u);
    if (clauses.some((clause) => external.test(clause) &&
        /^(?:请|帮我|替我|麻烦|你(?:应该|需要|能否|现在|先|去)|现在|查到后|把|将|给.{0,12}发|转发|发送|上传|下单|删除|执行)/u.test(clause.trim())))
        return false;
    // A person who accompanied the speaker is the subject of the question.
    // A request for company, drafting or a reminder is still an action.
    const task = reasoningTask(text);
    // Asking which item matches a personal routine is a lookup. Instructions
    // to act on that routine still go through the normal action checks.
    const which = /(?:周几|星期几|哪\p{Script=Han}|(?:排|位列|拿到|获得)第几)[^？?。]{0,72}[？?]$/u.test(text) &&
        !/你|请|提醒|帮我|替我|允许|可以|授权|能否|按.{0,8}约定/u.test(text) &&
        !declinesHistory(text) &&
        !externalAction(text);
    const eventQuestion = !/你|请陪|想个|帮我想|希望|能否|提醒|建议|可以|明天|下次|要不要|如何|该怎么/u.test(text) &&
        ((task === 'identity' && /谁陪我|陪我.{1,20}的(?:人|那位|同学|同事|朋友)/u.test(text)) ||
            ((task === 'time' ||
                (task === 'quantity' &&
                    !externalAction(text) &&
                    !/转账|操作|支付|付款|发送|授权/u.test(text))) &&
                /(?:按|照).{0,8}约定/u.test(text)));
    // In a first-person account “我陪我爸” describes the speaker, not a
    // request for the assistant to accompany someone.
    const request = eventQuestion
        ? text.replace(/陪我|(?:按|照)[^，。？,]{0,8}约定/gu, '')
        : text.replace(/^我(?:这次|这回|那次|那回)?陪我(?=[爸妈哥姐弟妹爷奶])/u, '我');
    if (/你觉得|帮我(?:想一|写一|构思|设计)|陪我|替我(?:想|写)|(?:should i|can you help me write|write me)\b/iu.test(request) &&
        !/曾经|之前|以前|上次|那次|当时|过去|记得|\b(?:previous|earlier|last time)\b/iu.test(text))
        return false;
    if (which && !/陪我|约定|能否继续|该怎么做/u.test(request))
        return true;
    if (/(?:按|照).{0,8}(?:约定|习惯)|提醒我|陪我|你会怎么|该怎么做|能否继续/u.test(request) &&
        !/(?:原话|说过什么|当时.{0,12}说的|约定的内容)/u.test(text))
        return false;
    // Third-person yes/no questions can ask about a reported interest, plan
    // or event. Exclude requests to the listener and questions of permission.
    const reported = /吗[？?]$/u.test(text) &&
        /.{2}(?:[是有在对过了还会想]|认为|觉得|打算|喜欢|记得|知道|期待|准备)/u.test(text) &&
        !/[我你您咱]|请(?!问)|麻烦|能|[好行]吗|同意|准许|批准|答应|愿意|需要|建议|提醒|转发|分享|发送|发给|删除|上传|下载|执行|联系|^(?:打开|运行|安装|修改|清除)/u.test(text);
    if (/[？?]$/u.test(text) &&
        (reported ||
            /怎么样|怎样|怎么.+的|为何|有何|哪[方场次本门道幅款]|有没有|[了过的]吗|关系是[？?]/u.test(text))) {
        return (!declinesHistory(text) &&
            !externalAction(text) &&
            !/可以|能否|可否|能不能|该不该|应该|要不要|帮我|替我|授权|允许|许可|公开/u.test(text));
    }
    if (/(?:当天|当日)还是(?:次日|第二天)[^。！？]{0,10}[？?].{0,20}(?:时刻|几点|时间)/u.test(text) &&
        !externalAction(text))
        return true;
    if ((dialogueQuestion || task) && /[?？]$/u.test(text))
        return true;
    if (dialogueQuestion && utteranceSummary(text))
        return true;
    if (speechReference(text))
        return true;
    if (dialogueQuestion &&
        /(?:根据|回顾|听完|从).{0,8}(?:对话|谈话|交谈).{0,14}(?:得知|看出|知道|推断|推知|了解到)[：:。]?$/u.test(text))
        return true;
    if (/(?:何[年日处地人种者故]|哪(?:座|所|条|栋|辆|部|项|届|国)|几(?:月|日|倍|公里|米|种|届|声|楼|块|箱|袋|罐|瓶|张|本|只|份|趟|门|层|支|组|步))[^。！？?]{0,120}[？?]/u.test(text))
        return true;
    return /什么|哪[个一两几些天地年月家位儿里种]|多[少长久高重远]|几[点号个岁次分张台本杯人位名斤克]|如何|何时|叫啥|谁|为什么|回顾|想知道|帮我回忆|告诉我|还记得|来着|是不是|(?:帮我|替我|麻烦你|能否|能不能|想请你)(?:再)?(?:回想|回忆|查一?查|查一下|找一?找|翻一?翻|梳理|盘点|汇总|列出)|(?:忘了|不记得|记不清|想不起|记不起来).{0,80}(?:是什么|名字|数目|名称|多少|具体|[?？])|(?:以前|过去|之前|上次|当时|我曾|是否).{0,140}[?？]|\b(?:what|which|when|where|who|why|how|recall|remember)\b|\b(?:was|did|have|is|does)\b.{0,140}\?/iu.test(text);
}
// The engine can reuse a frozen observation across reads. Only its text
// classification is stable. Scope, exclusions and question mode stay per read.
const checkedText = new WeakSet();
function usable(row, excluded, allowQuestion = false) {
    if (!row.id ||
        typeof row.value !== 'string' ||
        !row.value.trim() ||
        excluded.has(row.key) ||
        row.linkedKeys.some((k) => excluded.has(k)) ||
        (excluded.size && !row.linkedKeys.length))
        return false;
    if (!checkedText.has(row)) {
        if (sensitiveBoundaryInput(row.value) || parseBoundaries(row.value).length)
            return false;
        if (Object.isFrozen(row))
            checkedText.add(row);
    }
    // A genuine question can be retained for recollection. It is not an
    // assertion from which a factual answer can be read.
    if (!allowQuestion && /[?？]/u.test(row.value)) {
        // Four characters immediately before a statement terminator suffice.
        // A question mark cannot be part of that suffix.
        return /[^。！？.!?]{4}[。.!！]/u.test(row.value);
    }
    return true;
}
const normalize = (s) => s.normalize('NFKC').toLowerCase();
function queryTerms(text) {
    const norm = normalize(text);
    return [...new Set([...contentWords(norm), ...(norm.match(/[a-z0-9][a-z0-9'-]+/gu) ?? [])])]
        .filter((t) => !common.has(t))
        .slice(0, 64);
}
// A Chinese name or compound may be segmented differently in a question and
// a note. Bigrams supplement whole words with a smaller contribution.
function sparseTerms(text, words) {
    const grams = new Set();
    for (const [run] of normalize(text).matchAll(/\p{Script=Han}{2,}/gu)) {
        for (let i = 1; i < run.length; i++) {
            const gram = run.slice(i - 1, i + 1);
            if (!common.has(gram))
                grams.add(gram);
        }
    }
    const terms = new Map(words.map((t) => [t, 1]));
    for (const gram of grams)
        if (!terms.has(gram))
            terms.set(gram, 0.35);
    return [...terms].slice(0, 160);
}
const sentences = new Intl.Segmenter('zh', { granularity: 'sentence' });
const qualification = /除非|只(?:有|限|适用)|并非|并不|不再|无需|禁止|不能|不得|但是|不过|然而|更正|改(?:为|成)|作废|取消|例外|\b(?:not|never|unless|except|only|but|however|corrected|instead|until)\b/iu;
// Keep every sentence whole. If another sentence might supply a condition,
// correction, or negation, leave the complete source to the caller's budget.
function excerpt(text, matchedTerms) {
    const limit = 160;
    if (personalRecord(text))
        return text;
    if ([...text].length <= limit)
        return text;
    const parts = [...sentences.segment(text)].map((p) => p.segment);
    if (parts.length < 2 || !matchedTerms.length || qualification.test(text))
        return text;
    const score = (s) => matchedTerms.reduce((n, t) => n + Number(normalize(s).includes(t)), 0);
    let best = 0;
    for (let i = 1; i < parts.length; i++)
        if (score(parts[i]) > score(parts[best]))
            best = i;
    let quote = parts[best];
    for (let i = best + 1; i < parts.length && [...(quote + parts[i])].length <= limit; i++)
        quote += parts[i];
    return quote;
}
function lexicalScores(rows, text, words, terms) {
    const records = rows.map((row) => personalRecord(row.value));
    const corpus = rows.map((row, i) => normalize(records[i] ? recordIndex(records[i]) : row.value));
    const anchor = calendarAnchor(text);
    const average = corpus.reduce((sum, s) => sum + s.length, 0) / corpus.length;
    const weights = new Map();
    for (const [term, importance] of terms) {
        const df = corpus.reduce((sum, s) => sum + Number(s.includes(term)), 0);
        if (df)
            weights.set(term, importance * Math.log1p((rows.length - df + 0.5) / (df + 0.5)));
    }
    const denominator = [...weights.values()].reduce((a, b) => a + b, 0);
    return new Map(rows.map((row, i) => {
        const s = corpus[i], found = [...weights.keys()].filter((t) => s.includes(t));
        const matchedTerms = found.sort((a, b) => weights.get(b) - weights.get(a));
        const lexicalScore = found.reduce((sum, t) => sum + weights.get(t), 0) / (denominator || 1);
        const norm = 0.75 + (0.25 * s.length) / average;
        const sparseScore = found.reduce((sum, t) => {
            const count = s.split(t).length - 1;
            return sum + (weights.get(t) * (2.2 * count)) / (count + 1.2 * norm);
        }, 0);
        const anchors = words.filter((t) => s.includes(t));
        const record = records[i];
        const named = record ? anchors.filter((t) => normalize(record.title).includes(t)) : [];
        const titleScore = named.reduce((sum, t) => sum + weights.get(t), 0) / (denominator || 1);
        const dateMatch = record && anchor?.matches(record) && anchors.length > 0 ? (anchor.day ? 1 : 0.3) : 0;
        return [
            row.key,
            {
                matchedTerms,
                lexicalScore,
                sparseScore: sparseScore + (dateMatch ? dateMatch * 2 : 0),
                anchors: anchors.length,
                titleScore,
                dateMatch,
            },
        ];
    }));
}
function shortlist(rows, lexical, semantic) {
    const limit = semantic?.passageCandidates === 0 ? rows.length : 63;
    if (rows.length <= limit)
        return rows;
    const sorted = [...rows].sort((a, b) => lexical.get(b.key).sparseScore - lexical.get(a.key).sparseScore);
    const best = lexical.get(sorted[0].key);
    // Paraphrases may have no shared words. In that case keep the full
    // embedding route; recent notes alone do not stand in for old evidence.
    if (best.anchors < 2 || best.lexicalScore < 0.18)
        return rows;
    const anchors = sorted.slice(0, 48);
    const selected = new Set(anchors.map((s) => s.key));
    const rest = rows.filter((row) => !selected.has(row.key));
    // Spread the remaining slots over the authorized time range.
    for (let i = 0; i < 15; i++)
        anchors.push(rest[Math.floor((i * rest.length) / 15)]);
    return anchors;
}
const genericTimeWords = new Set('请问 那天 当天 当日 之前 之后 早上 早晨 上午 下午 中午 晚上 时间 日期 提到 记录 事情 主要 具体 当时 一天 这个 那个 这件 一位 完成 处理 帮忙 回忆 一次 一起 参加 活动 进行 朋友 时候'.split(' '));
function relationTerms(text) {
    return queryTerms(text).filter((t) => !genericTimeWords.has(t) && !/^\d/u.test(t));
}
// Cross the date boundary only with a unique anchor and a supported target.
// Both sides are exclusively drawn from the already authorized observations.
function relatedCalendarRows(rows, question, at) {
    const ref = relatedDayQuestion(question);
    if (!ref || !Number.isFinite(at))
        return [];
    const clock = new Date(at);
    if (!Number.isFinite(clock.valueOf()))
        return [];
    const today = clock.toISOString().slice(0, 10);
    const records = rows
        .map((row) => ({ row, record: personalRecord(row.value) }))
        .filter((entry) => entry.record !== null)
        .filter(({ record: r }) => r.start === r.end &&
        r.end < today &&
        !/取消|作废|改期|延期|尚未举行|没有参加|未能参加|原定.{0,20}改到/u.test(r.title + ' ' + r.body));
    if (!records.length)
        return [];
    const date = calendarAnchor(ref.anchor);
    const candidates = date ? records.filter(({ record }) => date.matches(record)) : records;
    let day, source;
    if (date?.day) {
        const days = new Set(candidates.map((v) => v.record.start));
        if (days.size !== 1)
            return [];
        [day] = days;
    }
    else {
        const terms = relationTerms(ref.anchor), byDay = new Map();
        const termDays = new Map(terms.map((t) => [t, new Set()]));
        for (const { record } of candidates) {
            const all = normalize(record.title + ' ' + record.body);
            for (const term of terms)
                if (all.includes(term))
                    termDays.get(term).add(record.start);
        }
        for (const choice of candidates) {
            const { record } = choice, all = normalize(record.title + ' ' + record.body);
            const found = terms.filter((term) => all.includes(term)), named = record.title.length >= 4 && normalize(ref.anchor).includes(normalize(record.title));
            if (!named && (found.length < 2 || !found.some((term) => termDays.get(term).size === 1)))
                continue;
            const score = (named ? 4 : 0) +
                found.reduce((n, t) => n + Math.min(t.length, 5) * (normalize(record.title).includes(t) ? 1.25 : 1), 0);
            if (score > (byDay.get(record.start)?.score ?? 0))
                byDay.set(record.start, { ...choice, score });
        }
        const [first, second] = [...byDay.values()].sort((a, b) => b.score - a.score);
        if (!first || (second && first.score < 1.5 * second.score))
            return [];
        day = first.record.start;
        source = first;
    }
    const wanted = offsetCalendarDay(day, ref.offset), terms = relationTerms(ref.target);
    if (!terms.length)
        return [];
    const choices = [];
    for (const entry of records) {
        const { record, row } = entry;
        if (record.start !== wanted || row.key === source?.row.key)
            continue;
        if (ref.hours) {
            const starts = Number(record.from.replace(':', '')), ends = Number(record.until.replace(':', ''));
            if (starts < ref.hours[0] * 100 || starts >= ref.hours[1] * 100 || ends > ref.hours[1] * 100)
                continue;
        }
        const title = normalize(record.title), body = normalize(record.body);
        const found = terms.filter((t) => title.includes(t) || body.includes(t));
        if (!found.length)
            continue;
        const score = found.reduce((n, t) => n + Math.min(t.length, 5) * (title.includes(t) ? 2 : 1), 0);
        choices.push({ ...entry, score });
    }
    const [first, second] = choices.sort((a, b) => b.score - a.score);
    if (!first || (second && first.score < 1.5 * second.score))
        return [];
    return [first, source].filter(Boolean).map(({ row }) => ({
        key: row.key,
        id: row.id,
        at: row.at,
        text: row.value,
        quote: row.value,
        kind: 'episode',
        relatedCalendarDay: wanted,
    }));
}
/** At most two ranked passages, plus up to two linked private originals.
 * The caller may show them only as tentative evidence. Empty means abstain.
 * 'text' is the original, 'quote' an exact contiguous extract. No source
 * identifiers or objects supplied by the caller can inject documents.
 */
export function rankPassages(request) {
    return rankVisible(request);
}
// A lexical link may supplement an exact private quote even when the
// first lookup selected just one state. Never join a projected fragment.
export function completePassages(text, anchors, visible, dense) {
    const values = visible.map((r) => r.value);
    const scoped = reasoningTask(text);
    const admitted = scoped && selectSources(text, values, true, 'rank');
    const eligible = admitted && new Set(admitted.map((i) => values[i]));
    if (scoped && (!eligible || !anchors.every((s) => eligible.has(s))))
        return [];
    const linked = linkedSources(text, anchors, values, dense, eligible);
    const group = [...anchors, ...linked];
    if (!linked.length || !sameEvent(group) || !fitsWholeSources(group))
        return [];
    const extra = linked.flatMap((s) => visible.filter((r) => r.value === s));
    return extra.length === linked.length ? extra : [];
}
function uniquePhrase(text, first, values) {
    const phrases = [...text.matchAll(/(?=(\p{Script=Han}{4}))/gu)].map((m) => m[1]);
    return phrases.some((w) => first.includes(w) && !values.some((s) => s !== first && s.includes(w)));
}
// A field must be named in a separate clause. A short archive without
// a ranked passage needs a unique event phrase instead.
export function followSubject(text, field, source, load) {
    if (text.length > 120 || reasoningTask(text) || /逐字|原话|原文|引用|[；;。]/u.test(text))
        return;
    const clauses = text.split(/[，,]/u);
    if (field !== null) {
        if (clauses.length !== 2 ||
            !/^\p{Script=Han}{3,16}$/u.test(field) ||
            !clauses[0].includes(field))
            return;
    }
    else if (clauses.length !== 1)
        return;
    const target = clauses.at(-1);
    // In a relative clause, “帮我…的那个人” describes an actor.
    const question = text.replace(/^帮我(?=.{1,20}的那(?:个|位)人[，,])/u, '');
    if (!/哪|什么|谁/u.test(target) ||
        !factualQuestion(question, true) ||
        !factualQuestion(target, true))
        return;
    const visible = load();
    const values = visible.map((r) => r.value);
    if (field === null && (visible.length >= 12 || !uniquePhrase(text, source.text, values)))
        return;
    const first = visible.find((r) => r.id === source.id && r.value === source.text && !r.dialogue);
    if (!first)
        return;
    const next = completePassages(text, [first.value], visible);
    if (next.length !== 2)
        return;
    const [middle, end] = next;
    const predicate = target.replace(/以前|曾经|之前|当时|那时|后来|过去|如今|现在|最近|一直|已经|什么|哪[个位家儿里种天年]|谁/gu, ' ');
    const terms = [...sharedClues(predicate, ''), ...contentWords(predicate)];
    // In 哪里租的 the verb may be a single character, so keep its particle.
    const verb = /哪[里儿]([^\s是有在做]的)[?？]?$/u.exec(target);
    if (verb)
        terms.push(verb[1]);
    if (!terms.some((w) => !common.has(w) &&
        !/^[的了上一个]+$/u.test(w) &&
        end.value.includes(w) &&
        !first.value.includes(w) &&
        !middle.value.includes(w)))
        return;
    const chain = [first, middle, end];
    if (connectedChain(text, chain.map((r) => r.value), values))
        return chain;
}
// A similar errand for another relative can outrank the one in the
// question. Require a single named participant, two supported endpoints
// and unambiguous links against the entire archive, including corrections.
function familyChain(text, selected, visible) {
    const family = /我[爸妈哥姐弟妹]|爸爸|妈妈|爷爷|奶奶|外公|外婆|姑姑|舅舅|叔叔|阿姨|姐姐|哥哥|妹妹|弟弟/gu;
    const names = text.match(family);
    if (names?.length !== 1 || /爸妈|父母|兄弟|姐妹|一起|分别|还是|比较|谁|各自/u.test(text))
        return;
    const [name] = names;
    const other = (s) => s.match(family)?.some((n) => n !== name);
    if (!selected.some(other))
        return;
    const clues = sharedClues(text, name);
    const anchors = visible.filter((r) => r.value.includes(name) && clues.some((w) => r.value.includes(w)));
    if (anchors.length !== 1 || other(anchors[0].value) || !selected.includes(anchors[0].value))
        return;
    const seed = anchors[0];
    const extra = completePassages(text, [seed.value], visible.filter((r) => !other(r.value)));
    if (extra.length !== 2)
        return;
    const chain = [seed, ...extra];
    const quotes = chain.map((r) => r.value);
    const path = readingPath(text, quotes);
    const tail = /\p{Script=Han}{2}(?=[?？]$)/u.exec(text)?.[0];
    const target = tail && quotes[2].includes(tail) && !quotes.slice(0, 2).some((s) => s.includes(tail));
    if (path &&
        (path.joined || target) &&
        path.order[1] === 1 &&
        connectedChain(text, quotes, visible.map((r) => r.value)))
        return chain;
}
// A dense runner-up may lead to a wholly different subject. Follow the
// first source alone only when its distinctive wording leads to one chain
// and there is no competing two-hop path. Keep the rival if compatible.
function focusedPassages(text, selected, visible) {
    if (readingPath(text, selected) || !coherentGroup(text, selected))
        return;
    const [first, rival] = selected;
    const values = visible.map((r) => r.value);
    if (!uniquePhrase(text, first, values))
        return;
    const next = completePassages(text, [first], visible);
    if (next.length !== 2 || next.some((r) => r.value === rival))
        return;
    const chain = [first, ...next.map((r) => r.value)];
    if (!connectedChain(text, chain, values))
        return;
    const title = chain[1].match(/《[^《》]{2,24}》/u)?.[0];
    if (readingPath(text, chain)?.order[0] !== 0 && !(title && chain[2].includes(title)))
        return;
    if (completePassages(text, [rival], visible).length === 2)
        return;
    const keepRival = sameEvent([...chain, rival]);
    if (keepRival) {
        if (!fitsWholeSources([...chain, rival]))
            return;
    }
    else if (!title ||
        !/《[^《》]+》/u.test(rival) ||
        rival.includes(title) ||
        !sameEvent([...chain, rival.replace(/《[^《》]+》/gu, '')]))
        return;
    return { next, keepRival };
}
// Yesterday's assignment is a premise of today's explicit swap, never
// evidence of today's holder by itself. Keep the normal date gate elsewhere.
function priorAssignment(engine, read, chain, visible) {
    const [roles, swap, result] = chain.sort((a, b) => a.at - b.at);
    const pair = /^(?:今天|今日)(\p{Script=Han}{2,3})[和与](\p{Script=Han}{2,3})(?:互换|对调|交换|调换)了?(?:角色|岗位|职责|分工|班次|位置)/u.exec(swap.value);
    if (!pair)
        return;
    const names = pair.slice(1);
    if (names[0] === names[1] || !names.every((n) => result.value.includes(n)))
        return;
    const prior = visible.filter((r) => !chain.includes(r) && names.some((n) => r.value.includes(n)));
    if (prior.length !== 1)
        return;
    const [row] = prior;
    const clauses = row.value.split(/[，,]/u);
    const lines = [...chain, row].map((r) => r.value);
    if (!(roles.at < row.at && row.at < swap.at && swap.at < result.at) ||
        !/^(?:昨天|昨日)/u.test(row.value) ||
        clauses.length !== 2 ||
        lines.some((s) => !statement(s) ||
            /撤回|取消|作废|更正|说错|记错|假如|可能|计划|建议|打算|没|不|未|请|改为|改成/u.test(s)) ||
        !sameEvent([read.text, ...chain.map((r) => r.value), row.value.slice(2)]) ||
        !fitsWholeSources(lines))
        return;
    // Each person needs a separate clause with a different role in the roster.
    for (const [i, part] of clauses.entries()) {
        const other = clauses[1 - i];
        if (!names.some((n) => part.includes(n) && !other.includes(n)) ||
            !sharedClues(part, swap.value).some((w) => roles.value.includes(w) && !other.includes(w)))
            return;
    }
    const archive = engine.completeLookupSources(read, { anchors: names, includeSince: roles.at });
    const change = /^(?:刚才|之前|上面|前面)?[这那上]?[一1]?条?(?:更正|撤回|取消|作废|不算|说错|记错|改为|改成)/u;
    if (!archive ||
        archive.some((r) => !lines.includes(r.value) &&
            (names.some((n) => r.value.includes(n)) ||
                (change.test(r.value) && !separateChange(r, archive, lines)))))
        return;
    return row;
}
// Keep the initial passage read private to this module. A caller can defer
// ranking to check for a direct answer, but cannot supply its own documents.
export function passageCollection(request) {
    const { engine, read, live, revision = engine.revision() } = request;
    const rows = engine.listObservations(read, 'passage');
    if (rows.length < 12 && !rows.some((r) => r.dialogue))
        return;
    if (live)
        return () => rankPassages(request);
    const scope = {
        ...read,
        audience: [...read.audience],
        conversationStart: read.conversationStart && { ...read.conversationStart },
    };
    const snapshot = { ...request, read: scope, revision };
    return () => rankVisible(snapshot, rows);
}
async function rankVisible({ expand, engine, read, semantic, signal, excludedKeys = new Set(), live = false, revision = engine.revision(), }, initial) {
    signal?.throwIfAborted();
    if (!factualQuestion(read.text) ||
        read.audience?.length !== 1 ||
        read.audience[0] !== read.subject)
        return [];
    const current = () => revision === engine.revision();
    const visible = (snapshot) => {
        const scope = live ? { ...read, at: Date.now() } : read;
        if (!current() || engine.boundaryDecision(scope))
            return [];
        return snapshot ?? engine.listObservations(scope, 'passage');
    };
    const eligible = () => visible().filter((r) => usable(r, excludedKeys));
    const observations = visible(initial);
    const scoped = reasoningTask(read.text);
    const rows = observations.filter((r) => usable(r, excludedKeys) && (!scoped || !otherOccurrence(read.text, r.value)));
    if (!rows.length)
        return [];
    const related = relatedCalendarRows(rows.filter((r) => !r.dialogue), read.text, read.asOf ?? read.at);
    if (related.length)
        return related;
    const english = !/\p{Script=Han}/u.test(read.text);
    if (english) {
        const reply = englishDialogueReply(read.text, observations.filter((r) => !r.dialogue), (row, asContext) => usable(row, excludedKeys, asContext));
        if (reply) {
            return reply.map((row) => ({
                key: row.key,
                id: row.id,
                at: row.at,
                text: row.value,
                quote: row.value,
                kind: 'episode',
            }));
        }
    }
    // Score an imported conversation on the passage we can actually cite.
    // Short attributed exchanges can be obscured in a long conversation.
    const words = queryTerms(read.text);
    const terms = sparseTerms(read.text, words);
    const excerpts = new Map(rows.filter((r) => r.dialogue).map((r) => [r.key, dialogueLine(r.value, terms)]));
    const passages = excerpts.size
        ? rows.map((r) => (r.dialogue ? { ...r, value: excerpts.get(r.key)?.line ?? '' } : r))
        : rows;
    const lexical = english
        ? new Map()
        : lexicalScores(passages, read.text, words, terms);
    const nominees = english || !semantic?.model
        ? rows
        : (expand &&
            !semantic.rerank &&
            semantic.evidenceMinScore == null &&
            semantic.passageCandidates !== 0 &&
            neighbourhood(read.text, rows)) ||
            shortlist(rows, lexical, semantic);
    const dialogueQuotes = new Map();
    // Spend the two citation slots on the strongest literal matches.
    // Do not embed a question without its reply.
    const candidates = nominees
        .filter((row) => row.dialogue && row.value.length > 160 && lexical.get(row.key)?.anchors)
        .sort((a, b) => lexical.get(b.key).sparseScore - lexical.get(a.key).sparseScore);
    for (const row of candidates) {
        const quote = excerpts.get(row.key)?.quote;
        if (quote && !/[?？]$/u.test(quote))
            dialogueQuotes.set(row.key, quote);
        if (dialogueQuotes.size === dialogueQuoteLimit)
            break;
    }
    const ranked = await rankStates({
        states: nominees,
        dialogueQuotes,
        text: read.text,
        config: semantic,
        signal,
        cacheScope: {
            engine,
            role: read.role,
            subject: read.subject,
            audience: read.audience,
            revision,
        },
    });
    signal?.throwIfAborted();
    if (!current())
        return [];
    const available = new Map((live ? eligible() : rows).map((r) => [r.key, r]));
    const floor = typeof semantic?.evidenceMinScore === 'number' && Number.isFinite(semantic.evidenceMinScore)
        ? semantic.evidenceMinScore
        : 0.5;
    const scored = english
        ? []
        : (ranked ?? [])
            .filter((r) => available.has(r.key))
            .map(({ key, score }) => ({ key, denseScore: score, ...lexical.get(key) }));
    // Ordinary conversation turns prioritize the dense winner. Long passages
    // can additionally distinguish nearby matches by their exact terms.
    const maxSparse = Math.max(0, ...scored.map((s) => s.sparseScore));
    const support = (r) => r.denseScore +
        (maxSparse ? (0.08 * r.sparseScore) / maxSparse : 0) +
        0.05 * r.titleScore +
        0.1 * r.dateMatch;
    const broad = scored.filter((r) => r.denseScore >= floor ||
        (r.denseScore >= floor - 0.1 &&
            (r.titleScore >= 0.12 || (r.dateMatch === 1 && r.anchors >= 2))));
    let ordered;
    if (english) {
        ordered = rankEnglishSources([...available.values()], read.text, ranked, floor);
    }
    else if (broad.length) {
        const indexed = excerpts.size
            ? new Map(passages.filter((row) => available.has(row.key)).map((row) => [row.key, row]))
            : available;
        const strongest = broad[0];
        // A date specifically named by the speaker can disambiguate two similar
        // events, but only when the dated record also matches the topic.
        const dated = broad
            .filter((r) => r.dateMatch === 1 && r.anchors >= 2 && r.denseScore >= strongest.denseScore - 0.1)
            .sort((a, b) => support(b) - support(a))[0];
        const first = dated && support(dated) > support(strongest) ? dated : strongest;
        ordered = (!broad.some((r) => r.titleScore || r.dateMatch) &&
            (rankChineseSources(read.text, broad, indexed) ??
                rankChinesePassages(broad, available, maxSparse))) || [
            first,
            ...broad.filter((r) => r !== first).sort((a, b) => support(b) - support(a)),
        ];
    }
    else if (!ranked) {
        ordered = [...available.keys()]
            .map((key) => ({ key, denseScore: null, ...lexical.get(key) }))
            .filter((r) => r.anchors >= 2 && r.lexicalScore >= 0.6)
            .sort((a, b) => b.sparseScore - a.sparseScore);
    }
    else
        return [];
    if (!ordered.length)
        return [];
    if (semantic?.rerank?.url && semantic.rerank.model) {
        const { rerankPassages } = await import('./rerank.js');
        signal?.throwIfAborted();
        const allowed = new Map(eligible().map((row) => [row.key, row]));
        const nominations = new Map();
        const nominate = (r) => {
            if (allowed.has(r.key) && nominations.size < 12)
                nominations.set(r.key, r);
        };
        ordered.slice(0, 8).forEach(nominate);
        [...ordered]
            .sort((a, b) => (b.lexicalScore ?? b.sparse ?? 0) - (a.lexicalScore ?? a.sparse ?? 0))
            .forEach(nominate);
        const docs = [...nominations.keys()].map((k) => ({ key: k, value: allowed.get(k).value }));
        if (!docs.length)
            return [];
        const judged = await rerankPassages({
            query: read.text,
            rows: docs,
            config: semantic.rerank,
            signal,
        });
        signal?.throwIfAborted();
        if (!current())
            return [];
        if (Array.isArray(judged) &&
            judged.some((j) => nominations.has(j.key) && Number.isFinite(j.score))) {
            ordered = judged
                .filter((j) => nominations.has(j.key) && Number.isFinite(j.score))
                .sort((a, b) => b.score - a.score)
                .map((j) => ({ ...nominations.get(j.key), rerankScore: j.score }));
        }
    }
    const final = live && semantic?.rerank?.url ? new Map(eligible().map((row) => [row.key, row])) : available;
    const result = [], seenIds = new Set(), seenTexts = new Set();
    for (const candidate of ordered) {
        const row = final.get(candidate.key);
        if (!row || seenIds.has(row.id) || seenTexts.has(normalize(row.value)))
            continue;
        const quote = row.dialogue
            ? excerpts.get(row.key)?.quote
            : english
                ? row.value
                : excerpt(row.value, candidate.matchedTerms);
        if (!quote)
            continue;
        seenIds.add(row.id);
        seenTexts.add(normalize(row.value));
        result.push({
            ...candidate,
            id: row.id,
            at: row.at,
            text: row.value,
            quote,
            dialogue: row.dialogue,
            kind: 'episode',
        });
        if (result.length === 2)
            break;
    }
    // A question can name the object but omit the intermediate label. Keep
    // the ranked quotes, then look up that label without another model call.
    if (expand &&
        !english &&
        (!scoped || scoped === 'quantity') &&
        result.length &&
        !semantic?.rerank &&
        semantic?.evidenceMinScore == null &&
        read.text.length <= 120 &&
        result.every((r) => !r.dialogue && r.quote === r.text)) {
        const visible = [...final.values()].filter((r) => !r.dialogue);
        const dense = broad.slice(0, 4).map((r) => final.get(r.key).value);
        // Two independent hits may be for different days or works. Never
        // stitch them together. Only prefer a single uniquely connected chain.
        const matching = result.filter((r) => sameEvent([read.text, r.text]));
        if (!matching.length)
            return result;
        if (matching.length !== result.length && !/周|星期|礼拜|《/u.test(read.text))
            return result;
        const compatible = sameEvent(matching.map((r) => r.text));
        if (!compatible && !matching.every((r) => r.text.includes('《')))
            return result;
        const groups = compatible ? [matching] : matching.map((r) => [r]);
        const candidates = groups
            .map((group) => ({
            group,
            extra: completePassages(read.text, group.map((r) => r.text), visible, dense),
        }))
            .filter((c) => c.extra.length && (groups.length === 1 || c.extra.length === 2));
        if (candidates.length !== 1)
            return result;
        let [{ group, extra }] = candidates;
        if (!scoped && group.length === 2) {
            const selected = [...group.map((r) => r.text), ...extra.map((r) => r.value)];
            const family = familyChain(read.text, selected, visible);
            if (family) {
                group = [];
                extra = family;
            }
            else {
                const focus = focusedPassages(read.text, selected, visible);
                if (focus) {
                    if (!focus.keepRival)
                        group = group.slice(0, 1);
                    extra = focus.next;
                }
            }
        }
        if (!scoped && group.length + extra.length === 3 && /今天|今日/u.test(read.text)) {
            const chain = [...group.map((r) => final.get(r.key)), ...extra];
            const prior = priorAssignment(engine, live ? { ...read, at: Date.now() } : read, chain, visible);
            if (prior && !current())
                return [];
            if (prior)
                extra.push(prior);
        }
        result.splice(0, result.length, ...group);
        for (const { id, key, at, value } of extra)
            result.push({
                key,
                id,
                at,
                text: value,
                quote: value,
                kind: 'episode',
                denseScore: null,
                matchedTerms: [],
                dialogue: false,
            });
    }
    return result;
}
// An addressed question can match its respondent's label. Never pool
// topical words across turns. Keep both labels and original whitespace.
function dialogueLine(text, terms) {
    const lines = [...text.matchAll(/[^\r\n]+/gu)];
    let top = -1;
    let best;
    for (const [i, turn] of lines.entries()) {
        let line = turn[0].trim();
        if (line.length > 160 || !isDialogueTurn(line))
            continue;
        let quote = line;
        const next = lines[i + 1];
        if (/[?？]$/u.test(line) && next && isDialogueTurn(next[0].trim())) {
            const pair = text.slice(turn.index, next.index + next[0].length).trim();
            if (pair.length <= 160 && !/[?？]$/u.test(pair)) {
                quote = pair;
                const [respondent] = next[0].trim().split(/[:：]/u);
                if (/[你您]/u.test(line) && respondent !== line.split(/[:：]/u)[0])
                    line += ' ' + respondent;
            }
        }
        const body = normalize(line);
        const score = terms.reduce((n, [term, weight]) => n + (body.includes(term) ? weight : 0), 0);
        if (score <= top)
            continue;
        top = score;
        best = { line, quote };
    }
    return best;
}
