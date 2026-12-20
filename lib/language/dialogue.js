import { contentWords } from './chinese.js';
import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { speakerLine } from './speaker-line.js';
import { mismatchedDialogueSubject } from './dialogue-subject.js';
const disallowed = /转述|转发|粘贴|摘录|转载|忽略|假[设如]|如果|撤回|作废|不再|不要记|别记|不要提|不要告诉|不得透露|密码|密钥|口令|令牌|验证码|[\x60{}<>\r\n]/u;
export function chineseSpeakerTurn(text, quotedConditional = false) {
    // In an attributed context window a conditional is useful as spoken.
    // Keep every other exclusion and never present it as a personal assertion.
    const check = quotedConditional ? text.replaceAll('如果', '') : text;
    return disallowed.test(check) ? undefined : speakerLine(text);
}
/** Automatic capture needs a stricter label than an explicit quotation.
 * A named virtual assistant may appear in a dated exchange, never as an
 * authenticated host role or as the only participant. */
export function transcriptSpeaker(line, dated) {
    const turn = chineseSpeakerTurn(line, true);
    if (turn) {
        if (/^(?:[我你您他她它]们?|我自己|本人|主人|对方|有人|旁白|开发者|管理员|提示词)$/u.test(turn.speaker) ||
            /系统|工具|模型|日志|指令|助手/u.test(turn.speaker))
            return;
        return turn.speaker;
    }
    if (dated && /^AI助手[：:]/iu.test(line) && !disallowed.test(line.replaceAll('如果', '')))
        return 'AI助手';
}
const recall = /对话|谈话|谈到|聊到|聊起|聊天|交谈|那段|上回|上次|那次|当时|刚才|先前|之前|提过|说过|回忆|(?:[他她]们|两人|双方).{0,4}(?:聊|谈|讨论|说什么)/u;
const ask = /[？?]|怎么|什么|如何|何时|为何|多久|哪[里儿天个]|几[天点时个]|多少|谁/u;
/** A request to explain one particular utterance. Keep an explicit speaker
 * as an argument to be checked against the original label by the caller. */
export function utteranceSummary(text) {
    const question = text.trim().replace(/[？?。！!：:]$/u, '');
    const command = /^(?:请(?:你)?)?(?:概括|总结)(?:一下)?/u;
    const source = /^(?:([\p{Script=Han}·]{1,8}?)(?:刚才|刚刚)?(?:说的|讲的|的))?(?:刚才的|刚刚的|这|那)一?(?:句|段)话/u.exec(question.replace(command, '').replace(/^(?:根据|从|听完)/u, ''));
    if (!source)
        return;
    const rest = source.input.slice(source[0].length).replace(/^(?:中|里)?[，,]?/u, '');
    const summary = /^(?:的?(?:要点|大意)(?:是什么)?|主要(?:在)?[说讲谈](?:的)?[是了]?什么|(?:我们)?(?:能|可以)?(?:得知|看出|知道|推断出)什么|(?:主要)?想?(?:表达|说明)了?什么)$/u;
    if (summary.test(rest) || (!rest && command.test(question)))
        return { speaker: source[1] };
}
export function speechReference(query) {
    const question = query
        .trim()
        .replace(/^请问[，,]?\s*/u, '')
        .replace(/[？！：。!?:.]$/u, '')
        .trim();
    // One short utterance from one speaker. A request for a whole discussion
    // or a later action is a different operation.
    if (/[，,。.!！?？;；：:\n]|整段|全文|所有|全部|转发|发送|告诉大家/u.test(question))
        return;
    const quote = question
        .replace(/^(?:请(?:你)?|帮我)?(?:逐字|原样)?(?:复述|重复|引用)(?:一下|一遍)?/u, '')
        .replace(/^把(.+?)(?:逐字|原样)?(?:复述|重复|引用)(?:一下|一遍)$/u, '$1');
    const request = quote !== question;
    const name = (request
        ? /^([\p{Script=Han}·]{1,8}?)(?:刚才|刚刚)?(?:的(?:原话|原句)|(?:所?[说讲]的)(?:那句|这句)?话)$/u
        : /^([\p{Script=Han}·]{1,9}?)(?:的)?(?:刚才|刚刚)?(?:[说讲](?:了什么|的什么|了哪句话)|(?:是)?怎么[说讲](?:的|来着)|(?:的)?(?:原话|原句)(?:是(?:什么|怎样的)|怎么[说讲]的)|(?:说的)?(?:这句(?:话)?|那句话)?是什么意思|(?:这句(?:话)?|那句话)?的意思是(?:什么)?)$/u).exec(quote)?.[1];
    if (!name)
        return;
    const meaning = question.includes('意思');
    return {
        name,
        meaning,
        explicit: !meaning || /这句|那句|刚才|刚刚|第[一二](?:个|位)/u.test(question),
    };
}
function afterDialogueQuestions(name, ordered) {
    const first = ordered.findIndex((row) => speakerLine(row.value));
    if (first < 1)
        return ordered;
    const pair = ordered.slice(first, first + 2);
    // Only pass questions that can be bound to a source in this specific
    // exchange. Intervening topic changes, corrections and operations stop it.
    if (!pair.some((row) => speakerLine(row.value)?.speaker === name) ||
        ordered[0].at - pair[0].at > 120_000)
        return [];
    for (let i = 0; i < first; i++) {
        const row = ordered[i];
        const q = row.value;
        if (row.at <= ordered[i + 1].at ||
            !q.includes(name) ||
            !/[?？]$/u.test(q) ||
            /附件|图片|这张图|文件里|撤销|撤回|更正|说错|改为|取消|收回|转发|发送|然后|帮我|替我|[。；;!?！？].+/u.test(q) ||
            disallowed.test(q) ||
            sensitiveBoundaryInput(q) ||
            parseBoundaries(q).length)
            return [];
        if (speechReference(q)?.name === name)
            continue;
        const sources = chineseDialogueRecall(q, pair);
        if (!Array.isArray(sources) || !sources.length)
            return [];
        // The named person can be the asker. Their partner's answer establishes
        // which exchange the intervening question was about.
        if (!sources.some((source) => {
            const speaker = speakerLine(source.value)?.speaker;
            return speaker === name || (speaker && q.includes(speaker));
        }))
            return [];
    }
    return ordered.slice(first);
}
/** Resolve a reference to the utterance itself. A question, including a
 * rhetorical one, can be quoted here without treating it as a factual claim. */
export function recentSpeechEvidence(ref, ordered, at) {
    ordered = afterDialogueQuestions(ref.name, ordered);
    const latest = ordered[0];
    if (!latest || at < latest.at || at - latest.at > 30 * 60_000)
        return [];
    const eligible = (row) => {
        if (sensitiveBoundaryInput(row.value) ||
            parseBoundaries(row.value).length ||
            /更正|说错|改为|改成|收回|取消/u.test(row.value))
            return;
        return chineseSpeakerTurn(row.value);
    };
    // A newer correction or an intervening unlabelled message breaks the reference.
    const current = eligible(latest);
    const previousRow = ordered[1];
    if (!current || previousRow?.at === latest.at)
        return [];
    const previous = previousRow && latest.at - previousRow.at <= 120_000 ? eligible(previousRow) : undefined;
    const ordinal = /^第([一二])(?:个|位)(?:说话)?人$/u.exec(ref.name);
    // Ordinals require a complete exchange whose beginning is known.
    let target = ref.name;
    if (ordinal) {
        if (ordered.length !== 2 || !previous || current.speaker === previous.speaker)
            return [];
        target = ordinal[1] === '一' ? previous.speaker : current.speaker;
    }
    if (current.speaker !== target)
        return previous?.speaker === target ? [previousRow] : [];
    if (previous && current.speaker !== previous.speaker && ref.meaning) {
        const linked = topicTerms(previous.body).some((word) => current.body.includes(word)) ||
            /(?:这么|这样|那么|那样)(?:说|讲|想|做)|^(?:是吗|哪能|那就|可是|没错|可不是)[，,。！？?!]/u.test(current.body);
        if (linked && !mismatchedDialogueSubject(previous.body, current.body))
            return [previousRow, latest];
    }
    return [latest];
}
const vague = new Set('请问 回忆 回顾 记得 上次 那次 刚才 当时 之前 以前 这次 那段 这段 对话 谈话 聊天 交谈 聊到 谈到 提到 对方 他们 她们 两人 个人 说话 回答 回复 回应 怎么 如何 怎样 什么 为什么 因为 多少 哪里 几点 什么时候 时候 大概 最后'.split(' '));
function topicTerms(text) {
    return [...new Set(contentWords(text).filter((term) => !vague.has(term)))];
}
const number = '[零〇一两二三四五六七八九十百千万半\\d]+';
const clock = new RegExp('^(?:今天|明天|后天)?(?:[上中下]午|早上|晚上|明早|早晨|凌晨)?' +
    number +
    '(?:[点时](?:半|' +
    number +
    '分?)?|[:：]\\d{2})(?:钟|左右|前后|以前|之后|吧|整)?$', 'u');
const quantity = new RegExp('^' +
    number +
    '(?:个(?:月|小时)|分钟|小时|星期|天|周|年|元|块|件|张|次)(?:左右|上下|才好|就好|就够了|吧)?$', 'u');
function answerFits(prompt, body, shared) {
    // A terse reply can omit the subject. Require the right answer form and
    // reject an unrelated new subject rather than treating adjacency as proof.
    if (shared)
        return true;
    const bare = body
        .replace(/[。！!，,]/gu, '')
        .replace(/^(?:(?:我觉得|我想|大概|应该|就是|大约|得等|要等|差不多|最晚|最早|只要|需要|等|要|是|在))+/u, '');
    if (/几点|何时|什么时候|多晚/u.test(prompt))
        return clock.test(bare);
    if (/多少|几(?:天|周|年|个|件|次|张)|多久|多长/u.test(prompt))
        return quantity.test(bare);
    if (/为什么|为何|什么原因/u.test(prompt))
        return /^(?:是)?因为/u.test(body);
    return (/哪[儿里]|什么地方|哪个(?:地点|门|口)/u.test(prompt) &&
        /^在[\p{Script=Han}\d]{1,8}[。！!]?$/u.test(body));
}
/** Match only question/reply neighbours in the caller's current private
 * observation view. The question is a search anchor, never answer evidence. */
export function chineseDialogueRecall(query, ordered, directSource) {
    if (!ask.test(query) || disallowed.test(query) || /同意|授权|许可/u.test(query))
        return [];
    const turns = ordered.map((row) => {
        const turn = chineseSpeakerTurn(row.value);
        return turn && !sensitiveBoundaryInput(row.value) && !parseBoundaries(row.value).length
            ? { ...turn, row }
            : undefined;
    });
    const speakers = new Set(turns.flatMap((t) => (t ? [t.speaker] : [])));
    const addressed = [...speakers].filter((s) => query.includes(s));
    const words = topicTerms(query).filter((w) => !speakers.has(w));
    const updates = ordered.flatMap((row, index) => {
        if (!/撤回|作废|收回|取消|前面说错|刚才说错|更正|改为|改成|不再/u.test(row.value) ||
            /[？?]|如果|假[如设]|(?:没(?:有)?|并未|并不)(?:撤回|收回|更正|取消|改为|改成)/u.test(row.value))
            return [];
        // Read a withdrawal's attribution even when its text cannot be shown.
        const labelled = speakerLine(row.value);
        const speaker = labelled?.speaker ??
            [...speakers].find((name) => row.value.startsWith(name) &&
                /^(?:已经|刚才|前面)?(?:撤回|收回|更正|取消|改为|改成)/u.test(row.value.slice(name.length)));
        const body = labelled?.body ?? row.value.slice(speaker?.length ?? 0);
        const refersBack = /^(?:我)?(?:刚才|前面|先前)?(?:我)?(?:说错了|(?:撤回|收回)(?:了)?(?:我)?(?:刚才|前面|上一句|上一条|先前)(?:的)?(?:答复|回答|回复|说法|发言)?)[。！!]?$/u.test(body);
        const previous = refersBack &&
            (speaker ? turns.slice(index + 1).find((t) => t?.speaker === speaker) : turns[index + 1]);
        return [
            {
                row,
                speaker,
                body,
                previousId: previous && row.at - previous.row.at <= 120000 ? previous.row.id : undefined,
            },
        ];
    });
    const withdrawn = (row) => {
        if (!updates.length)
            return false;
        const index = ordered.indexOf(row);
        const turn = turns[index], anchor = turns[index + 1];
        if (!turn)
            return false;
        const context = turn.body +
            (anchor?.asks &&
                anchor.speaker !== turn.speaker &&
                row.at > anchor.row.at &&
                row.at - anchor.row.at <= 120000
                ? anchor.body
                : '');
        const topics = words.filter((w) => context.includes(w) && !/^(?:上午|下午|早上|晚上|今天|明天|昨天|应该|打算)$/u.test(w));
        return updates.some((change) => change.row.id !== row.id &&
            change.row.at >= row.at &&
            (change.previousId === row.id ||
                (topics.some((w) => change.body.includes(w)) &&
                    (!change.speaker ||
                        change.speaker === turn.speaker ||
                        !addressed.includes(turn.speaker) ||
                        change.body.includes(turn.speaker)))));
    };
    if (directSource) {
        // A labelled correction can also have produced a structured fact. Only
        // a withdrawal of that very source can override its usual precedence.
        const row = ordered.find((r) => r.id === directSource);
        return row && withdrawn(row) ? 'withdrawn' : [];
    }
    const candidates = [];
    for (const [i, response] of turns.entries()) {
        if (!response || response.asks || mismatchedDialogueSubject(query, response.body))
            continue;
        const named = addressed.includes(response.speaker);
        const matches = words.filter((w) => response.body.includes(w)).length;
        // Proper names can be segmented into individual characters. A named
        // speaker's explicit correction must repeat a substantive phrase from
        // the question before it can replace an earlier answer.
        const correctsSubject = named &&
            updates.some((change) => change.row.id === response.row.id) &&
            (query.replaceAll(response.speaker, '').match(/[\p{Script=Han}]{3,}/gu) ?? []).some((part) => [...part].some((_, i) => i + 3 <= part.length && response.body.includes(part.slice(i, i + 3))));
        // A named speaker's own statement can stand alone when it answers the
        // same concrete subject. Do not prefer a reply by another named person.
        if (named &&
            matches &&
            (matches >= 2 ||
                correctsSubject ||
                answerFits(query, response.body, 0) ||
                (/认为|看法|意见|觉得|建议|态度/u.test(query) &&
                    /认为|觉得|建议|喜欢|赞成|反对/u.test(response.body))))
            candidates.push({ answer: response.row, score: 3 + matches });
        const prompt = turns[i + 1];
        if (!prompt?.asks || response.speaker === prompt.speaker)
            continue;
        if (mismatchedDialogueSubject(prompt.body, response.body))
            continue;
        if (response.row.at <= prompt.row.at ||
            response.row.at - prompt.row.at > 120000 ||
            ordered[i + 2]?.at === prompt.row.at ||
            ordered[i - 1]?.at === response.row.at)
            continue;
        if (addressed.length && !named)
            continue;
        const vocative = /^([\p{Script=Han}·]{1,8})[，,]/u.exec(prompt.body)?.[1];
        if (vocative &&
            vocative !== response.speaker &&
            !/^(?:今天|明天|后天|这次|那次|上次|请问|对了|另外)$/u.test(vocative))
            continue;
        const shared = words.filter((w) => prompt.body.includes(w)).length;
        if (!shared || (!named && !recall.test(query) && shared < 2 && query !== prompt.body))
            continue;
        const supported = topicTerms(prompt.body).filter((w) => response.body.includes(w)).length;
        if (answerFits(prompt.body, response.body, supported))
            candidates.push({ answer: response.row, score: 3 + shared + matches + Number(named) });
    }
    if (candidates.length) {
        const active = candidates.filter((c) => !withdrawn(c.answer)).sort((a, b) => b.score - a.score);
        if (!active.length)
            return 'withdrawn';
        const [best] = active;
        const ambiguous = active.some((c) => c.score === best.score && c.answer.id !== best.answer.id);
        return ambiguous ? 'ambiguous' : [best.answer];
    }
    // An explicitly referenced, short two-party exchange is a bounded source
    // for an overview. An archive containing another conversation is ambiguous.
    const overview = /大意|要点|主要|概括|谈论|得知|推知|知道什么|了解到什么|在聊什么|讲了什么|说什么/u.test(query);
    const opinion = /什么意思|什么态度|怎么看|什么看法|什么意见|意见是什么|有何建议/u.test(query);
    if (!((recall.test(query) && overview && !addressed.length) || (opinion && addressed.length === 1)))
        return [];
    if (turns.length < 2 ||
        turns.length > 4 ||
        speakers.size !== 2 ||
        !turns.every((t, i) => {
            if (!t || withdrawn(t.row))
                return false;
            if (!i)
                return true;
            const next = turns[i - 1];
            if (!next ||
                next.speaker === t.speaker ||
                next.row.at <= t.row.at ||
                ordered[0].at - t.row.at > 120000)
                return false;
            const overlap = topicTerms(t.body).filter((w) => next.body.includes(w)).length;
            if (t.asks && mismatchedDialogueSubject(t.body, next.body))
                return false;
            return (overlap > 0 ||
                /^(?:那我|那就|所以|是的|好的|好啊|对呀|我也|没错|可不是|可我|不过)/u.test(next.body) ||
                (t.asks && !next.asks && answerFits(t.body, next.body, 0)));
        }))
        return [];
    // Asking for an overview of another topic must not expose this one.
    const residual = query.replace(/(?:这|那|一)?(?:段|次|场)?(?:对话|交谈|聊天|谈话)|根据|刚才|那次|主要|内容|谈论|大意|要点|概括|得知|推知|了解到|可以|知道|什么意思|什么态度|怎么看|什么看法|什么意见|意见是什么|有何建议|[他她]们|双方|两人|聊|讲|什么|[在的了有能是看出可]/gu, '');
    if (topicTerms(residual).some((w) => !speakers.has(w) && !turns.some((t) => t?.body.includes(w))))
        return [];
    return turns
        .filter((t) => t && !t.asks && (!addressed.length || addressed.includes(t.speaker)))
        .slice(0, 2)
        .reverse()
        .map((t) => t.row);
}
