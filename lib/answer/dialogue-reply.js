import { chineseSpeakerTurn, speechReference } from '../language/dialogue.js';
import { sensitiveBoundaryInput } from '../language/boundaries.js';
import { externalAction } from '../retrieval/turn-intent.js';
import { optOut, stop, uncertain } from './grounding-grammar.js';
const unsafe = /授权|允许|准许|许可|同意|应该帮|批准|请你|帮我|替我|必须|记得去|提醒|转发|支付|发送|转账|删除|执行|公开|联系|上传|撤回|收回|作废|取消|更正|说错|改为|改成|不要|不能|不是|上次是|听说|据说|请勿|下次|以后|今后|别忘/u;
const locations = '窗口|柜台|入口|出口|站台|检票口|登机口|会议室|教室|展厅|车站|楼层';
const placeQuestion = new RegExp('哪(?:一)?(?:个|间|座|处|道|号)?(' + locations + ')', 'u');
const timeQuestion = /几点|什么时候|何时/u;
const clock = /^(?:是|在|要到|定在)?(?:今天|明天|当天|次日)?(?:凌晨|上午|中午|下午|晚上|早上)?(?:[零〇一二两三四五六七八九十\d]{1,3}点(?:半|[零〇一二三四五六七八九十\d]{1,3}分)?|(?:[01]?\d|2[0-3]):[0-5]\d)(.*)$/u;
const clean = (s) => s.replace(/[。！？!?]+$/u, '').trim();
/** Report a single complete, authorized line when the user names its speaker. */
export function selectedSpeakerQuote(query, data) {
    if (data.reason !== 'speaker_quote' ||
        !data.tentative ||
        !data.selectedSources ||
        data.action !== 'consider historical evidence' ||
        data.evidence?.length !== 1)
        return;
    const [entry] = data.evidence;
    const quote = entry.quote;
    const reference = speechReference(query);
    if (!reference ||
        reference.meaning ||
        !entry.id ||
        entry.sourceForm !== 'whole' ||
        !quote ||
        quote.length > 180 ||
        stop.test(quote) ||
        unsafe.test(quote) ||
        sensitiveBoundaryInput(quote) ||
        externalAction(quote))
        return;
    const line = chineseSpeakerTurn(quote);
    const ordinal = /^第[一二](?:个|位)(?:说话)?人$/u.test(reference.name);
    if (line && (line.speaker === reference.name || ordinal))
        return line.speaker + '说：“' + line.body + '”';
}
/** A fallback for reporting what an identified speaker answered. The caller
 * uses it only after a bare abstention, never to override another answer. */
export function quotedDialogueReply(query, data) {
    if (data.action !== 'consider historical evidence' ||
        !data.tentative ||
        !data.selectedSources ||
        data.attributed ||
        data.evidence?.length !== 2)
        return null;
    const [first, second] = [...data.evidence].sort((a, b) => Number(a.at) - Number(b.at));
    if (typeof first.id !== 'string' ||
        !first.id ||
        typeof second.id !== 'string' ||
        !second.id ||
        first.id === second.id ||
        !Number.isSafeInteger(first.at) ||
        !Number.isSafeInteger(second.at) ||
        second.at <= first.at ||
        second.at - first.at > 120_000 ||
        !first.quote ||
        !second.quote ||
        first.quote.length + second.quote.length > 180)
        return null;
    const joined = [query, first.quote, second.quote].join(' ');
    if (stop.test(joined) ||
        unsafe.test(joined) ||
        uncertain.test(joined) ||
        optOut.test(query) ||
        externalAction(joined) ||
        sensitiveBoundaryInput(joined))
        return null;
    const ask = chineseSpeakerTurn(first.quote), reply = chineseSpeakerTurn(second.quote);
    if (!ask?.asks ||
        !reply ||
        reply.asks ||
        ask.speaker === reply.speaker ||
        ask.speaker.length < 2 ||
        reply.speaker.length < 2 ||
        /[。！？!?，,；;]/u.test(clean(ask.body) + clean(reply.body)))
        return null;
    // Bind both names to their grammatical roles. The subject between them
    // must be repeated in the original question, independent of the answer field.
    const text = clean(query).replace(/^(?:请问|上次|那次|当时|之前|刚才)+/u, '');
    if (!text.startsWith(ask.speaker))
        return null;
    const divider = text.indexOf(reply.speaker, ask.speaker.length);
    if (divider < 0)
        return null;
    const lead = text.slice(ask.speaker.length, divider);
    const topic = /^(?:当时|上次|那次|曾经)?(?:询问|问起|问到|问)(?:过|了)?(.+?)(?:的时候|时|之后|后)?[，,]?$/u.exec(lead)?.[1];
    if (!topic || topic.length < 2 || !ask.body.includes(topic))
        return null;
    const speech = text.slice(divider + reply.speaker.length).replace(/^(?:当时|那时|之前|又)/u, '');
    const general = /^(?:是)?怎么(?:回答|回复|答复|答|说)(?:的)?$/u.test(speech);
    if (!general && !/^(?:回答|答复|说|提到|告诉[他她]|让[他她])/u.test(speech))
        return null;
    const source = clean(ask.body), value = clean(reply.body);
    const target = placeQuestion.exec(source) ?? timeQuestion.exec(source);
    if (!target)
        return null;
    const askedSubject = source.slice(0, target.index).replace(/^(?:请问|想问一下)/u, '');
    if (!askedSubject.startsWith(topic) ||
        !/^(?:(?:要|得|应|应该|需要|可以|能|是|去|到|在|走|从))*$/u.test(askedSubject.slice(topic.length)))
        return null;
    if (!general) {
        const field = placeQuestion.exec(speech) ?? timeQuestion.exec(speech);
        if (!field ||
            !/^(?:回答(?:说)?|答复|说|提到|告诉[他她]|让[他她])(?:的|要|得|是|去|到|在|从|走|应该|需要)*$/u.test(speech.slice(0, field.index)))
            return null;
        const tail = speech.slice(field.index + field[0].length);
        if (tail && !source.endsWith(tail))
            return null;
    }
    const place = target[1];
    if (place) {
        if (!general && placeQuestion.exec(speech)?.[1] !== place)
            return null;
        const reportedField = new RegExp('^(?:(?:要|得|应该)?(?:去|到|在|从|走|选)|是)([\\p{Script=Han}A-Za-z0-9·-]{1,24}?)' +
            place +
            '(.*)$', 'u').exec(value);
        if (!reportedField ||
            /哪|什么|某|[这那]个|待定|其他|另一个|还是|或者/u.test(reportedField[1]) ||
            (reportedField[2] && !source.endsWith(reportedField[2])))
            return null;
    }
    else {
        if (!timeQuestion.test(source) || (!general && !timeQuestion.test(speech)))
            return null;
        const time = clock.exec(value);
        if (!time || (time[1] && !source.endsWith(time[1])))
            return null;
    }
    return reply.speaker + '当时回答：“' + reply.body + '”';
}
