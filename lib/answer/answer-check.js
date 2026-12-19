import { prepareReading, readExtract } from './extractive.js';
import { extractFacts } from '../memory/engine.js';
import { isChineseTurn, renderMemoryContext } from './presentation.js';
import { chineseVersion, offScene, requestsVerbatim } from '../language/chinese.js';
import { applyGroundedCandidate, groundedAnswerCandidate } from './grounded-answer.js';
import { memoryOnlyMissingReply, physicalLength, requestedMissingReply, unavailableAnswer, } from './answerability.js';
import { quotedDialogueReply } from './dialogue-reply.js';
// Only an unqualified absence-of-knowledge answer is eligible. A qualified
// answer, refusal, cancellation or request for clarification passes through.
const abstention = /^(?:我)?(?:暂时|还|也)?(?:不知道|不清楚|不记得)[。.!！]?$/u;
const question = /[?？]|哪|多少|什么|怎么|谁|几[号点天次个]|还记得|告诉我|按.{0,8}约定/u;
const pairs = [
    ['name', '称呼', '名字', '姓名'],
    ['timezone', '时区'],
    ['editor', '编辑器'],
    ['language', '语言'],
    ['location', '住址', '所在地'],
];
function fieldAppears(key, text) {
    const aliases = pairs.find(([canonical]) => canonical === key);
    if (key.length < 2)
        return false;
    if (key === 'name' && !/我(?:自己)?的(?:称呼|姓名|名字)|(?:名字|姓名|称呼)是什么来着/u.test(text))
        return false;
    const direct = (aliases ?? [key]).find((a) => text.toLowerCase().includes(a));
    if (direct) {
        const tail = text
            .slice(text.toLowerCase().lastIndexOf(direct) + direct.length)
            .replace(/[\s？?。！!，,]/gu, '');
        // The selected key must be the target of the question. An additional
        // noun after it (“排练室的装修材料”) asks for a different property.
        return !tail.replace(/现在|以前|原先|过去|目前|最初|之前|后来|到底|当时|具体|最后|原来|最新|曾经用|的值|的记录|[改换](?:成|之?前|以前)|选的|定的|来着|什么|哪一?[个里儿款家种天位号间条张本件台套支辆份处所座把]|多少|几[点号个]|时候|时间|地方|颜色|[的是叫为用在有填写了又都还呢啊呀]/gu, '');
    }
    const property = /^(.+)的(位置|名字)$/u.exec(key);
    return Boolean(property &&
        text.includes(property[1]) &&
        (property[2] === '位置'
            ? /哪里|哪儿|在哪|放哪|收哪|什么地方/u
            : /叫什么|名字|怎么称呼/u).test(text));
}
// A shared noun alone is insufficient. For example, a stored meeting room
// number cannot answer how many windows the room has.
const dimensions = [
    [
        /哪天|哪一?年|哪一?月|几点|几号|何时|什么时候|星期几|周几|多久|多长的?时间/u,
        /日期|时间|时刻|日子|期限|生日|周期|时长|窗口|时区/u,
    ],
    [
        /多少|几[个次份天人扇张本台条件把辆千百块元]/u,
        /数量|人数|次数|个数|金额|价格|预算|份数|天数|容量|时长|费用|上限|下限|总数/u,
    ],
    [/颜色|什么色/u, /颜色|色/u],
    [/品牌|牌子|厂商|厂家/u, /品牌|牌子|厂商|厂家/u],
    [/型号|版本|款式/u, /型号|版本|款式/u],
    [physicalLength, /尺寸|大小|身高|长度|宽度|高度/u],
    [/尺寸|多大|多重|重量/u, /尺寸|大小|身高|长度|重量|宽度|高度/u],
    [/在哪里|在哪儿|放在哪|放哪儿|收在哪|什么地方/u, /位置|地点|地址|住址|所在地|location/u],
];
function answerFromFact(fact, text) {
    if (!fact || typeof fact.value !== 'string')
        return '';
    const value = fact.value.trim();
    // Do not reveal another field, turn a quote into instructions, or repeat
    // a multi-clause passage which might include a former value or an exception.
    if (!value ||
        [...value].length > 80 ||
        /[\n\r;；。！？!?<>\x60]|密[钥码]|私钥|验证码|令牌/u.test(value))
        return '';
    if (fact.mode === 'adapt') {
        // The raw baseline may use this same rule if its quote contains a literal
        // trigger. A proposed behavior never means that an action has been run.
        if (!fact.cue || !text.includes(fact.cue) || !/(?:约定|说好|老规矩|照旧)/u.test(text))
            return '';
        if (/发送|支付|转账|删除|执行|运行|下单|联系|上传|发给/u.test(value))
            return '';
        return '按我们的约定，可以' + value + '。';
    }
    let key = String(fact.key ?? '');
    if (key.startsWith('past/'))
        key = key.slice(5);
    if (key.startsWith('scope/')) {
        const [, scope, ...rest] = key.split('/');
        if (!text.includes(scope))
            return '';
        key = rest.join('/');
    }
    if (!fieldAppears(key, text))
        return '';
    if (dimensions.some(([asked, supported]) => asked.test(text) && !supported.test(key)))
        return '';
    return '你先前给出的记录是「' + value + '」。';
}
function fromQuote(source, text) {
    if (typeof source !== 'string' ||
        !source.trim() ||
        source.length > 480 ||
        offScene(source) ||
        /转述|举例|引用|假设|粘贴/u.test(source))
        return '';
    const clauses = source
        .split(/[，,。；;]/u)
        .map((s) => s.trim())
        .filter(Boolean);
    // Examine a complete utterance first to preserve corrections and negations.
    // Permit individual clauses only when they cannot change one another's sense.
    const facts = extractFacts(source);
    if (!facts.length && !/不是|而是|其实|不过|但是|除了|假如|除非|取消|更正|改成/u.test(source)) {
        for (const clause of clauses)
            facts.push(...extractFacts(clause));
    }
    const history = chineseVersion(text) !== 'current';
    const applicable = facts.filter((f) => !f.startDate && history === f.key.startsWith('past/'));
    const replies = [...new Set(applicable.map((f) => answerFromFact(f, text)).filter(Boolean))];
    return replies.length === 1 ? replies[0] : '';
}
/** Use exactly the authorized reader input. Supports Mem0's raw memory too. */
function recoverBareAnswer(answer, text, data) {
    if (typeof answer !== 'string' ||
        !abstention.test(answer.trim()) ||
        !isChineseTurn(text) ||
        !question.test(text) ||
        /别提|不要提|不要回答|不要用|不必回忆|翻译|举例|编造|猜猜|为什么|而不是|和.{1,12}分别|还是|是否|是不是|支持什么|能不能|有没有|[他她你]们?的|(?:同事|朋友|邻居|室友|家人|妈妈|爸爸|同学|经理|同伴)的/u.test(text))
        return answer;
    if (!data || data.action === 'clarify' || data.action === 'skip')
        return answer;
    if (data.tentative) {
        const reply = quotedDialogueReply(text, data);
        if (!reply)
            return answer;
        const visible = renderMemoryContext(data, text);
        return data.evidence?.every((e) => typeof e.quote === 'string' && visible.includes(JSON.stringify(e.quote)))
            ? reply
            : answer;
    }
    if (offScene(text))
        return answer;
    if (typeof data.memory === 'string')
        return fromQuote(data.memory, text) || answer;
    if (data.items?.length !== 1 || !renderMemoryContext(data, text, 240))
        return answer;
    const item = data.items[0];
    // An adapt-only record hides its source and trigger; a naked abstention
    // does not authorize us to expose that hidden information to the user.
    if (item.action !== 'explicit' ||
        typeof item.value !== 'string' ||
        !item.evidence?.some((source) => typeof source?.id === 'string' && source.id))
        return answer;
    const reply = item.kind === 'episode' || item.key?.startsWith('episode/')
        ? fromQuote(item.value, text)
        : answerFromFact(item, text);
    return reply || answer;
}
function verifiedLookup(data) {
    return (data?.verifiedSchedule ?? data?.verifiedDialogue ?? data?.verifiedHandoff ?? data?.verifiedLink);
}
function declinesMemory(system) {
    const prompt = system.normalize('NFKC').replace(/\s+/gu, ' ');
    return (
    // Restricting the source to the current message differs from asking
    // the assistant to answer just the current user's question.
    /(?:禁止|不得|不要|不可|不能|严禁|拒绝|不许|勿|不用|无须|无需|忽略|屏蔽|停用|禁用|关闭|别(?:用|参考|读取|使用)).{0,30}(?:记忆|历史|过往|个人信息|隐私|先前|保存的|之前的)|(?:仅|只)(?:能|允许|可)?(?:限于?|基于|根据|使用|参考|依据|看|用|采纳|读取|考虑|依赖|从)(?:这次|用户的?)?(?:当前|本轮|这条|最后一条)(?:用户的?)?(?:消息|提问|问题|输入|上下文)|(?:记忆|历史|个人信息).{0,16}(?:关闭|禁用|不得|不可|禁止)/u.test(prompt) ||
        /\b(?:do not|don't|never|without|ignore|avoid|skip|disable|cannot|must not|not allowed|no)\b.{0,65}\b(?:memor(?:y|ies)|history|personal (?:data|information|details)|previous (?:messages?|chats?|conversations?)|past conversations?|stored (?:facts?|data))\b|\bonly (?:use )?(?:the )?(?:current|last|latest) (?:user )?(?:message|request|question|input)\b/iu.test(prompt));
}
function constrainedOutput(system) {
    return /(?:只|仅|必须|请|严格).{0,14}(?:选项|字母|代码|表格|JSON|XML)|(?:respond|return|output).{0,20}(?:JSON|XML|letter)/iu.test(system);
}
function answerCheck(text, data) {
    const verified = verifiedLookup(data);
    if (verified?.question === text && data?.selectedSources && data.tentative) {
        const answer = verified.answer;
        return {
            candidate: {
                kind: data.verifiedSchedule
                    ? data.verifiedSchedule.period
                        ? 'schedule_period'
                        : 'weekday_schedule'
                    : data.verifiedHandoff
                        ? 'handoff'
                        : data.verifiedLink
                            ? 'linked_fact'
                            : 'verbatim',
                certainty: 'direct',
                answer,
                value: answer,
                obsolete: [],
            },
            direct: true,
        };
    }
    const missing = data?.action === 'missing' &&
        !data.items?.length &&
        !data.evidence?.length &&
        requestedMissingReply(text);
    if (missing)
        return { candidate: { kind: 'requested_missing_reply', answer: missing }, direct: true };
    if (data?.action === 'missing' && data.reason === 'aggregate_only')
        return { candidate: { kind: 'requested_missing_reply', answer: '不知道。' }, direct: true };
    const candidate = groundedAnswerCandidate(text, data);
    if (requestsVerbatim(text))
        return candidate?.kind === 'verbatim' ? { candidate, direct: true } : null;
    const shortQuestion = typeof text === 'string'
        ? text
            .trim()
            .replace(/([？?])\s*(?:请)?(?:只|仅)(?:回答|给出)(?:名称|名字|颜色|数值|编号|地点|时间|答案|原值)[。！!]?$/u, '$1')
        : '';
    const literalLookup = candidate?.kind === 'fact' &&
        candidate.key &&
        !/[\r\n，,。；;]/u.test(shortQuestion) &&
        /(?:是什么(?:颜色|名字|编号)?|是多少|叫什么(?:名字)?|放在哪[里儿]?|收在哪[里儿]?)[啊呢]?[？?]?$/u.test(shortQuestion);
    const fallback = recoverBareAnswer('不知道', text, data);
    const unavailable = !candidate && fallback === '不知道' ? unavailableAnswer(text, data) : null;
    if (!candidate && !unavailable && fallback === '不知道')
        return null;
    return {
        candidate,
        fallback,
        unavailable,
        direct: candidate?.kind === 'boundary' ||
            candidate?.speakNow === true ||
            candidate?.kind === 'permission_clarification' ||
            candidate?.kind === 'document_field' ||
            candidate?.kind === 'attributed_fact' ||
            Boolean(literalLookup),
    };
}
function checkedText(answer, check) {
    if (typeof answer !== 'string' || !check)
        return answer;
    if (check.direct && check.candidate)
        return check.candidate.answer;
    const improved = check.candidate?.kind === 'requested_missing_reply'
        ? answer
        : applyGroundedCandidate(answer, check.candidate ?? null);
    if (improved !== answer)
        return improved;
    if (check.unavailable?.matches(answer))
        return '不知道。';
    return (abstention.test(answer.trim()) || check.fallbackWhen?.matches(answer.trim())) &&
        check.fallback &&
        check.fallback !== '不知道'
        ? check.fallback
        : answer;
}
export function recoverMemoryAnswer(answer, text, data) {
    return checkedText(answer, answerCheck(text, data));
}
// The host uses this same check to bypass generation. An evaluator can
// record its separate reader diagnostic and the actual deliverable.
export function directMemoryAnswer(text, data) {
    const check = answerCheck(text, data);
    return check?.direct ? (check.candidate?.answer ?? null) : null;
}
export async function* checkStream(stream, check, stillCurrent, extract) {
    let buffer = [];
    let text = '';
    let index;
    for await (const chunk of stream) {
        if (!buffer) {
            yield chunk;
            continue;
        }
        buffer.push(chunk);
        const isText = (chunk.type === 'block-start' && chunk.blockType === 'text') ||
            chunk.type === 'text-delta' ||
            (chunk.type === 'block-end' && chunk.block.type === 'text');
        if (isText) {
            index ??= chunk.index;
            if (chunk.type === 'text-delta')
                text += chunk.text;
            if (chunk.type === 'block-end' && chunk.block.type === 'text') {
                if ((check.fallbackWhen || extract) && text && text !== chunk.block.text) {
                    yield* buffer;
                    buffer = null;
                    continue;
                }
                text = chunk.block.text;
            }
            const possible = check.candidate || check.unavailable || check.fallbackWhen?.prefix.test(text.trim())
                ? text.length <= 96
                : text.length <= 12 && (!text.trim() || /^[我暂还也不]/u.test(text.trim()));
            if (index === chunk.index && possible && buffer.length <= 96)
                continue;
        }
        else if (chunk.type === 'usage' && buffer.length <= (check.fallbackWhen ? 96 : 24)) {
            continue;
        }
        else if (chunk.type === 'finish' && chunk.reason.kind === 'stop' && index != null) {
            let replacement = checkedText(text, check);
            if (extract &&
                replacement === text &&
                abstention.test(text.trim()) &&
                stillCurrent() &&
                buffer.filter((c) => c.type === 'block-end').length === 1 &&
                buffer.filter((c) => c.type === 'block-start').length === 1)
                replacement = (await extract()) ?? text;
            if (replacement === text || !stillCurrent()) {
                yield* buffer;
                buffer = null;
                continue;
            }
            if (check.fallbackWhen || extract) {
                const start = buffer.findIndex((part) => part.type === 'block-start');
                if (start < 0) {
                    yield* buffer;
                    buffer = null;
                    continue;
                }
                yield* buffer.slice(0, start + 1);
                buffer = buffer.slice(start + 1);
                // The host may be cancelled or the record erased while waiting to
                // pull the first visible text delta after the native block-start.
                if (!stillCurrent()) {
                    yield* buffer;
                    buffer = null;
                    continue;
                }
            }
            else {
                yield { type: 'block-start', index, blockType: 'text' };
            }
            yield { type: 'text-delta', index, text: replacement };
            yield { type: 'block-end', index, block: { type: 'text', text: replacement } };
            yield* buffer.filter((c) => c.type === 'usage');
            // Adapter replay state belongs to the original completion.
            yield { type: 'finish', reason: chunk.reason };
            buffer = null;
            continue;
        }
        yield* buffer;
        buffer = null;
    }
    if (buffer)
        yield* buffer;
}
export async function* replyFromRecord(next, answer, valid) {
    if (!valid()) {
        yield* next();
        return;
    }
    yield* textReply(answer);
}
export async function* textReply(answer, usage) {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    const text = typeof answer === 'function' ? answer() : answer;
    yield { type: 'text-delta', index: 0, text };
    yield { type: 'block-end', index: 0, block: { type: 'text', text } };
    if (usage)
        yield usage;
    yield { type: 'finish', reason: { kind: 'stop' } };
}
// A remembered speech act authorizes text only. Hold a short generated
// reply until completion: never expose a tool call or start executing it.
async function* spokenResponse(next, entry, signal, valid) {
    const current = () => valid() && entry.stillVisible?.();
    const clarify = '这次想让我怎么回应？';
    signal?.throwIfAborted();
    if (!current()) {
        yield* textReply(clarify);
        return;
    }
    if (entry.check.direct && entry.check.candidate) {
        yield* textReply(entry.check.candidate.answer);
        return;
    }
    let answer = '', usage, stopped = false;
    for await (const part of next()) {
        signal?.throwIfAborted();
        if (part.type === 'usage')
            usage = part;
        else if (part.type === 'finish') {
            stopped = part.reason.kind === 'stop';
            break;
        }
        else if (part.type === 'block-end' && part.block.type === 'text')
            answer += part.block.text;
        else if (part.type === 'text-delta' ||
            part.type === 'reasoning-delta' ||
            (part.type === 'block-start' && ['text', 'reasoning'].includes(part.blockType)) ||
            (part.type === 'block-end' && part.block.type === 'reasoning'))
            continue;
        else
            break;
        if (answer.length > 1600)
            break;
    }
    signal?.throwIfAborted();
    yield* textReply(stopped && answer.trim() && current() ? answer : clarify, usage);
}
/** Bind recovery to this precise user input and injected evidence message. */
export function installAnswerCheck(ctx, engine) {
    const pending = new Map();
    ctx.effect(() => () => pending.clear());
    ctx.on('llm/stream', (request, next) => {
        if (!request.sessionId)
            return next();
        const entry = pending.get(request.sessionId);
        if (!entry || request.purpose)
            return next();
        const messages = request.messages ?? [];
        // The host can append runtime and skill context to the user's turn.
        // Another admission, assistant reply or tool result ends this opportunity.
        const at = messages.findLastIndex((m) => m.source?.kind === 'user');
        const systemText = () => [
            request.system ?? '',
            ...messages
                .filter((m) => m.role === 'system')
                .flatMap((m) => m.content.flatMap((block) => (block.type === 'text' ? [block.text] : []))),
        ].join('\n');
        if (declinesMemory(systemText())) {
            pending.delete(request.sessionId);
            return next();
        }
        if (entry.clearedLookup) {
            const lookup = entry.clearedLookup;
            pending.delete(request.sessionId);
            const reply = () => {
                const human = messages[at];
                if (request.messages !== messages ||
                    !human ||
                    human.role !== 'user' ||
                    human.source?.kind !== 'user' ||
                    human.id !== entry.humanId ||
                    !lookup.scope(human) ||
                    human.content.length !== 1 ||
                    human.content[0].type !== 'text' ||
                    human.content[0].text.trim() !== lookup.text ||
                    messages.some((m, i) => i !== at &&
                        !((m.role === 'system' && m.source?.kind === 'system-prompt') ||
                            (m.role === 'user' &&
                                ['runtime-context', 'skill-catalog'].includes(m.source?.kind ?? '')))))
                    return;
                return memoryOnlyMissingReply(systemText(), lookup.text);
            };
            const answer = reply();
            if (!answer)
                return next();
            return replyFromRecord(next, answer, () => !request.signal?.aborted &&
                Date.now() <= entry.expires &&
                engine.revision() === entry.revision &&
                entry.stillVisible?.() === true &&
                reply() === answer);
        }
        if (at < 1 ||
            messages[at].id !== entry.humanId ||
            messages[at].role !== 'user' ||
            messages[at - 1].id !== entry.evidenceId ||
            messages[at - 1].source?.kind !== 'dsh-mind-mem-plugin' ||
            messages
                .slice(at + 1)
                .some((m) => m.role !== 'user' ||
                !['runtime-context', 'skill-catalog'].includes(m.source?.kind ?? '')))
            return next();
        pending.delete(request.sessionId);
        if (entry.check.candidate?.kind === 'requested_missing_reply' &&
            constrainedOutput(systemText()))
            return next();
        if (entry.check.candidate?.kind === 'verbatim' &&
            messages[at].content?.some((b) => b.type !== 'text'))
            return next();
        // An answer may have come from earlier messages or a current attachment.
        // Absence in long-term storage alone cannot disprove those sources.
        if ((entry.check.unavailable ||
            ['permission_clarification', 'requested_missing_reply'].includes(entry.check.candidate?.kind ?? '')) &&
            (messages[at].content?.some((b) => b.type !== 'text') ||
                messages
                    .slice(0, at - 1)
                    .some((m) => m.role === 'assistant' || m.role === 'tool' || m.source?.kind === 'user')))
            return next();
        const valid = () => !request.signal?.aborted &&
            Date.now() <= entry.expires &&
            engine.revision() === entry.revision;
        if (entry.verifiedQuestion && entry.check.candidate) {
            const question = entry.verifiedQuestion, answer = entry.check.candidate.answer;
            const handoff = entry.check.candidate.kind === 'handoff';
            const period = entry.check.candidate.kind === 'schedule_period';
            const linked = entry.check.candidate.kind === 'linked_fact';
            const missing = entry.check.candidate.kind === 'weekday_schedule'
                ? '无法核对这趟班次。'
                : period
                    ? '无法核对这项时间安排。'
                    : handoff
                        ? '无法核对这项交接安排。'
                        : '没有可核对的原话。';
            const sameEvidence = () => {
                const memory = messages[at - 1];
                const block = memory?.content?.[0];
                return (memory?.id === entry.evidenceId &&
                    memory.source?.kind === 'dsh-mind-mem-plugin' &&
                    (entry.evidenceText === undefined ||
                        (memory.content?.length === 1 &&
                            block?.type === 'text' &&
                            block.text === entry.evidenceText)));
            };
            const sameQuestion = () => request.messages === messages &&
                sameEvidence() &&
                messages[at]?.id === entry.humanId &&
                messages[at]?.source?.kind === 'user' &&
                messages[at].content.length === 1 &&
                messages[at].content[0].type === 'text' &&
                messages[at].content[0].text.trim() === question &&
                (!(handoff || period || linked) || !constrainedOutput(systemText())) &&
                (!entry.namedSpeaker ||
                    (Boolean(memoryOnlyMissingReply(systemText())) &&
                        messages
                            .slice(0, at - 1)
                            .every((m) => (m.role === 'system' && m.source?.kind === 'system-prompt') ||
                            (m.role === 'user' &&
                                ['runtime-context', 'skill-catalog'].includes(m.source?.kind ?? ''))))) &&
                !messages
                    .slice(0, at - 1)
                    .some((m) => m.role === 'assistant' || m.role === 'tool' || m.source?.kind === 'user') &&
                messages
                    .slice(at + 1)
                    .every((m) => m.role === 'user' &&
                    ['runtime-context', 'skill-catalog'].includes(m.source?.kind ?? ''));
            if (!sameQuestion())
                return next();
            return textReply(() => {
                request.signal?.throwIfAborted();
                return sameQuestion() && valid() && entry.stillVisible?.() === true ? answer : missing;
            });
        }
        if (entry.speakerQuote && entry.check.candidate) {
            const quote = entry.check.candidate.answer;
            return textReply(() => {
                request.signal?.throwIfAborted();
                return valid() && entry.stillVisible?.() === true ? quote : '没有可核对的原话。';
            });
        }
        if (entry.spoken)
            return spokenResponse(next, entry, request.signal, valid);
        if (!valid())
            return next();
        if (entry.check.direct && entry.check.candidate) {
            // A question about a specific recorded rule or literal field has a
            // verified text answer, independent of provider chatter.
            // The stream contains only text and cannot perform the remembered action.
            return replyFromRecord(next, entry.check.candidate.answer, valid);
        }
        const reading = entry.reading;
        if (reading && request.provider && request.model) {
            const { provider, model, sessionId, signal } = request;
            const eligible = () => {
                const previous = messages[at - 1], human = messages[at];
                return (valid() &&
                    request.messages === messages &&
                    request.provider === provider &&
                    request.model === model &&
                    request.sessionId === sessionId &&
                    request.signal === signal &&
                    previous?.role === 'user' &&
                    human?.role === 'user' &&
                    previous?.id === entry.evidenceId &&
                    previous.source?.kind === 'dsh-mind-mem-plugin' &&
                    previous.content?.length === 1 &&
                    previous.content[0].type === 'text' &&
                    previous.content[0].text === entry.evidenceText &&
                    human?.id === entry.humanId &&
                    human.source?.kind === 'user' &&
                    human.content.length === 1 &&
                    human.content[0].type === 'text' &&
                    human.content[0].text.trim() === reading.question &&
                    !constrainedOutput(systemText()) &&
                    !declinesMemory(systemText()) &&
                    !/只(?:能|用|输出|返回).{0,10}(?:英语|英文|数值|数字|格式)|不(?:得|要|可).{0,10}(?:记忆|历史|个人信息)|\b(?:yaml|csv)\b/iu.test(systemText()) &&
                    messages.every((m, i) => i === at ||
                        i === at - 1 ||
                        (m.role === 'system' && m.source?.kind === 'system-prompt') ||
                        (m.role === 'user' &&
                            ['runtime-context', 'skill-catalog'].includes(m.source?.kind ?? ''))) &&
                    entry.stillVisible?.() === true &&
                    valid());
            };
            if (eligible())
                return checkStream(next(), entry.check, eligible, () => readExtract(reading, {
                    llm: ctx.get('llm'),
                    provider,
                    model,
                    sessionId,
                    signal,
                }));
        }
        return checkStream(next(), entry.check, valid);
    });
    const track = (session, human, injection, data, stillVisible, clearedScope, allowExtract = false) => {
        pending.delete(session.id);
        const text = human.content
            .filter((c) => c.type === 'text')
            .map((c) => c.text)
            .join('\n')
            .trim();
        const spoken = Boolean(data?.verifiedBehavior?.spokenAgreement &&
            (data.verifiedBehavior.literalTrigger || data.verifiedBehavior.verifiedScene));
        const evidenceText = injection.content?.length === 1 && injection.content[0].type === 'text'
            ? injection.content[0].text
            : undefined;
        const reading = allowExtract && stillVisible && evidenceText && !spoken && !clearedScope
            ? prepareReading(text, data, evidenceText)
            : undefined;
        const check = answerCheck(text, data) ?? (spoken || clearedScope || reading ? {} : null);
        if (!check)
            return;
        if (pending.size >= 128) {
            const oldest = pending.keys().next();
            if (!oldest.done)
                pending.delete(oldest.value);
        }
        pending.set(session.id, {
            humanId: human.id,
            evidenceId: injection.id,
            reading,
            evidenceText: data.verifiedLink || reading ? evidenceText : undefined,
            check,
            stillVisible,
            ...(clearedScope && { clearedLookup: { text, scope: clearedScope } }),
            spoken,
            speakerQuote: data.reason === 'speaker_quote' && check.candidate?.kind === 'verbatim',
            namedSpeaker: data.verifiedDialogue?.namedSpeaker,
            verifiedQuestion: verifiedLookup(data)?.question === text && check.direct ? text : undefined,
            revision: engine.revision(),
            expires: Date.now() + 120_000,
        });
    };
    // The host commits the current question before requesting the completion.
    // If that commit itself added a private observation, validate the original
    // evidence again. Other admitted messages never extend this entry.
    track.afterWrite = (session, id, before, external) => {
        const entry = pending.get(session.id);
        if (!entry ||
            entry.humanId !== id ||
            entry.revision !== before ||
            !entry.stillVisible ||
            engine.externalRevision() !== external)
            return;
        const after = engine.revision();
        if (entry.stillVisible() && engine.revision() === after)
            entry.revision = after;
    };
    return track;
}
