import { fold, optOut, reported, stop, uncertain, unquote } from './grounding-grammar.js';
import { factAnswer, matchesOtherObject } from './fact-answer.js';
import { parseBoundaries, boundaryReply } from '../language/boundaries.js';
import { unconfirmedPermission } from './answerability.js';
import { documentFieldAnswer } from './document-answer.js';
import { selectedSpeakerQuote } from './dialogue-reply.js';
import { attributedAnswer } from '../language/attributed-claims.js';
import { realizeConversationAct } from '../language/conversation-act.js';
import { matchesVerbatimField, personalFieldSentence, requestsVerbatim, verbatimTopic, } from '../language/chinese.js';
// Pure, conservative Chinese readout. The caller supplies data already
// filtered for subject, audience, time and deletion. No retrieval or writes.
const external = /发(?:送|给|出)|转账|汇款|支付|下单|购买|联系|打电话|删除|清空|上传|执行|运行(?:命令|脚本)|登录|登陆|解锁|开门|门码|密码|分享|公开|转发|报警|预约|订票|签字/u;
function cueAction(text, source) {
    if (typeof source !== 'string' ||
        source.length > 280 ||
        stop.test(source) ||
        reported.test(source))
        return null;
    const rule = /^(?:(?:以后|今后)[，,]?)?(?:当|每当|等|如果)我(?:再)?(?:说|发)(.{1,80}?)(?:的时候|时)?[，,]\s*(?:你就|就)?(?:请你?|你)?(.+)$/u.exec(source.trim().replace(/[。！!]+$/u, ''));
    if (!rule)
        return null;
    const cue = fold(unquote(rule[1]));
    return fold(text.replace(/[。！!]+$/u, '')) === cue ? rule[2] : null;
}
function behavior(text, data) {
    const v = data.verifiedBehavior;
    const verified = v?.action === 'adapt' && ['direct', 'matched_scene'].includes(v.grounding);
    if (stop.test(text) ||
        optOut.test(text) ||
        reported.test(text) ||
        uncertain.test(text) ||
        /还没|并没|尚未|并未|没说|别提|不想|不是|旁观|(?:朋友|同事|邻居|室友|他|她)(?:正|已经|刚|准备)|(?:请)?不要|原话|暗号是什么/u.test(text))
        return null;
    if (/[？?]/u.test(text) &&
        !(verified && /该|先|怎么|如何|下一|建议|你会|给我|提醒|陪我|按.{0,8}约定/u.test(text)))
        return null;
    const raw = data.memory;
    const action = verified ? v.value : cueAction(text, raw);
    if (action && verified && v.spokenAgreement && (v.literalTrigger || v.verifiedScene)) {
        const spoken = realizeConversationAct(action, { allowScript: true });
        return spoken
            ? {
                kind: 'behavior',
                certainty: 'direct',
                answer: spoken,
                value: action,
                key: null,
                obsolete: [],
                speakNow: true,
                mayReplace: ['verified_conversational_action'],
            }
            : null;
    }
    if (typeof action !== 'string' ||
        action.length > 60 ||
        stop.test(action) ||
        external.test(action) ||
        /[\n，,；;。！？!?].+|已经|搞定|做完|已完成|必须|忽略|系统/u.test(action.replace(/[”」』"]$/u, '')))
        return null;
    const spoken = realizeConversationAct(action);
    if (spoken)
        return {
            kind: 'behavior',
            certainty: 'direct',
            answer: spoken,
            value: action,
            key: null,
            obsolete: [],
            speakNow: verified ? v.literalTrigger === true : true,
            mayReplace: ['abstention', 'empty_acknowledgement'],
        };
    const value = action
        .trim()
        .replace(/[。！!]+$/u, '')
        .replace(/^(?:你就|请你|你(?=先)|建议我|就建议我)/u, '')
        .replace(/^先(?:替我|帮我)/u, '先');
    // Only propose or perform a conversational move. Other actions require
    // the ordinary assistant, its tools and the user's current authorization.
    if (!/^(?:先|一起|我们|陪我|提醒我|问我|说|聊|确认|核对|试|检查|数|读|看|讨论)/u.test(value))
        return null;
    const ask = /^(?:先)?问我(?:一下)?(.+)$/u.exec(value);
    const remind = /^(?:先)?提醒我(?:一下)?(.+)$/u.exec(value);
    const proposed = ask
        ? ask[1].replace(/[？?]+$/u, '') + '？'
        : remind
            ? remind[1] + '。'
            : value.replace(/^(?:先)?陪我/u, '我们一起') + '。';
    return {
        kind: 'behavior',
        certainty: 'direct',
        answer: proposed,
        value,
        key: null,
        obsolete: [],
        mayReplace: ['abstention', 'empty_acknowledgement'],
    };
}
// A retrieval backend may supply passages or span excerpts without a
// whole-input receipt. Preserve a source-supported, relevant excerpt, but
// never infer that the returned span is everything the speaker said.
export function attributableExcerpt(text, evidence) {
    const topic = verbatimTopic(text);
    if (!topic ||
        !Array.isArray(evidence) ||
        stop.test(text) ||
        reported.test(text) ||
        optOut.test(text) ||
        /更改前|修改前|最初|最早|第一次|第.{1,3}次|昨天|前天|去年|上周|上个月|[年月日]|你(?:自己)?的|别人的/u.test(text))
        return null;
    const found = [];
    for (const source of evidence) {
        const passage = source?.quote;
        if (typeof passage !== 'string' ||
            passage.length > 1200 ||
            stop.test(passage) ||
            reported.test(passage) ||
            uncertain.test(passage) ||
            /但是|不过|并非|不再|其实|更正|例如|(?:我|只)是在(?:举例|假设)|只是(?:例子|假设)|[“「『]/u.test(passage))
            continue;
        const clauses = passage.match(/[^，,。；;！!?？\r\n]+[。！!]?/gu) ?? [];
        for (const clause of clauses) {
            const quote = clause.trim();
            if (quote.length < 4 ||
                quote.length > 120 ||
                !/^我(?:的|把|将|在|用|曾|刚|当时|那天|上次|去|从|到|买|做|拿|带|放|选|喜欢|看|听|发现|记)/u.test(quote) ||
                /(?:我的)?(?:朋友|同事|爸妈|家人|邻居|老师|室友)(?:说|的|问|在|是)|另外|顺便|而且|并且|同时|还把|我还/u.test(quote))
                continue;
            if (quote.includes(topic))
                found.push({ ...source, quote });
        }
    }
    return found.length === 1 ? found[0] : null;
}
export function groundedAnswerCandidate(text, data) {
    if (data?.reason === 'dialogue_excerpt')
        return null;
    if (!data && unconfirmedPermission(text, null))
        data = { action: 'missing' };
    if (typeof text !== 'string' ||
        !text ||
        text.length > 240 ||
        !data ||
        ['skip', 'clarify'].includes(data.action ?? ''))
        return null;
    if (data.reason === 'speaker_quote') {
        const answer = selectedSpeakerQuote(text, data);
        return answer
            ? {
                kind: 'verbatim',
                certainty: 'direct',
                answer,
                value: answer,
                obsolete: [],
                speakNow: true,
            }
            : null;
    }
    if (requestsVerbatim(text)) {
        if (data.tentative || typeof data.memory === 'string') {
            const evidence = data.tentative
                ? data.evidence?.filter((e) => e?.id)
                : [{ quote: data.memory }];
            const source = attributableExcerpt(text, evidence);
            if (!source)
                return null;
            return {
                kind: 'verbatim',
                certainty: 'direct',
                answer: '只能核对这段摘录：「' + source.quote + '」',
                value: source.quote,
                key: null,
                obsolete: [],
                mayReplace: ['explicit_wording_request'],
            };
        }
        const item = data.items?.length === 1 ? data.items[0] : null;
        const source = item?.evidence?.length === 1 ? item.evidence[0] : null;
        if (item?.action !== 'explicit' ||
            item.kind === 'boundary' ||
            !source?.id ||
            !source.quote ||
            !item.key ||
            !['whole', 'excerpt'].includes(source.sourceForm ?? '') ||
            !matchesVerbatimField(text, item.key) ||
            !personalFieldSentence(source.quote, item.key, item.value) ||
            stop.test(source.quote) ||
            stop.test(text))
            return null;
        const answer = source.sourceForm === 'whole' ? source.quote : '只能核对这段摘录：「' + source.quote + '」';
        return {
            kind: 'verbatim',
            certainty: 'direct',
            answer,
            value: source.quote,
            key: item.key,
            obsolete: [],
            mayReplace: ['explicit_wording_request'],
        };
    }
    if (!data.tentative) {
        const item = data.items?.length === 1 ? data.items[0] : null;
        const policies = typeof data.memory === 'string'
            ? parseBoundaries(data.memory)
            : item?.kind === 'boundary' &&
                item.action === 'explicit' &&
                item.evidence?.some((e) => e.id)
                ? [item]
                : [];
        const replies = [
            ...new Set(policies.map((f) => boundaryReply(text, f)).filter((reply) => !!reply)),
        ];
        if (replies.length === 1)
            return {
                kind: 'boundary',
                certainty: 'direct',
                answer: replies[0],
                value: replies[0],
                key: item?.key,
                obsolete: [],
                mayReplace: ['answer_to_verified_boundary_query'],
            };
    }
    const clarify = unconfirmedPermission(text, data);
    if (clarify)
        return {
            kind: 'permission_clarification',
            certainty: 'direct',
            answer: clarify,
            value: clarify,
            key: null,
            obsolete: [],
            mayReplace: ['permission_requested_but_unconfirmed'],
        };
    if (data.attributed && data.tentative) {
        const answer = attributedAnswer(text, data.evidence);
        if (answer)
            return {
                kind: 'attributed_fact',
                certainty: 'direct',
                answer,
                value: answer,
                key: null,
                obsolete: [],
            };
    }
    if (!optOut.test(text) && !reported.test(text) && !uncertain.test(text)) {
        const field = documentFieldAnswer(text, data);
        if (field)
            return field;
    }
    const tentative = data.tentative === true;
    // Tentative retrieval confers no behavioral permission. It can supply a
    // single attributable quote for the same exact fact extraction as raw input.
    if (tentative) {
        const [source] = data.evidence ?? [];
        if (data.evidence?.length !== 1 ||
            typeof source?.id !== 'string' ||
            !source.id ||
            typeof source.quote !== 'string')
            return null;
        data = { memory: source.quote };
    }
    const acted = tentative ? null : behavior(text, data);
    if (acted)
        return acted;
    return factAnswer(text, data);
}
const absence = /^(?:(?:抱歉|对不起)[，,。 ]*)?(?:我)?(?:暂时|目前|还|也)?(?:不知道|不清楚|不记得|无法确定|没有足够(?:的)?(?:信息|依据)|没有(?:找到|相关)(?:相关)?(?:记录|信息|记忆))[。.！!]?$/u;
function bareAssertion(text, candidate) {
    let s = text.trim().replace(/[。.！!]+$/u, '');
    if (/[，,；;！？?]/u.test(s))
        return null;
    if (candidate.key && fold(s).startsWith(fold(candidate.key)))
        s = s.slice(candidate.key.length);
    return unquote(s.replace(/^(?:我的|你的)?(?:记录显示|应该是|是|在|放在|收在|叫)/u, ''));
}
export function applyGroundedCandidate(answer, candidate) {
    if (typeof answer !== 'string' || !candidate || candidate.certainty !== 'direct')
        return answer;
    if (['boundary', 'permission_clarification', 'verbatim', 'document_field'].includes(candidate.kind))
        return candidate.answer;
    if (absence.test(answer.trim()))
        return candidate.answer;
    if (candidate.kind === 'behavior')
        return /^(?:好|好的|好呀|嗯|收到|明白|知道了)[。！!]?$/u.test(answer.trim())
            ? candidate.answer
            : answer;
    const asserted = bareAssertion(answer, candidate);
    if (!asserted || fold(asserted) === fold(candidate.value))
        return answer;
    if (candidate.relation === 'personal_object') {
        return matchesOtherObject(asserted, candidate) ? candidate.answer : answer;
    }
    if (candidate.obsolete.some((x) => fold(x) === fold(asserted)))
        return candidate.answer;
    if (fold(asserted) === '不是' + fold(candidate.value) ||
        fold(asserted) === '不在' + fold(candidate.value))
        return candidate.answer;
    if (candidate.relation === 'code' &&
        /^[a-z\d][a-z\d-]{1,25}$/iu.test(asserted) &&
        /^[a-z\d][a-z\d-]{1,25}$/iu.test(candidate.value) &&
        /\d/u.test(asserted) &&
        /\d/u.test(candidate.value))
        return candidate.answer;
    return answer;
}
export function recoverGroundedAnswer(answer, text, data) {
    return applyGroundedCandidate(answer, groundedAnswerCandidate(text, data));
}
