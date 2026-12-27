import { extractChinese } from '../language/chinese.js';
import { conditionalRecord } from '../language/conditional-record.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import { personalRecord } from '../language/personal-record.js';
import { chineseSpeakerTurn, transcriptSpeaker } from '../language/dialogue.js';
import { hostRoleLine, speakerLine } from '../language/speaker-line.js';
export function normal(text) {
    return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}
// A small vocabulary for cross-language field names. User-defined fields
// retain their own names. Conditions are stored per cue, separate from values.
export const aliasGroups = {
    timezone: ['timezone', 'time zone', '时区'],
    name: ['name', 'call me', '名字', '姓名', '称呼'],
    language: ['language', '语言', '语种'],
    editor: ['editor', '编辑器'],
    location: ['location', '所在地', '住址'],
};
export function keyFor(field) {
    const n = normal(field);
    return Object.entries(aliasGroups).find(([, aliases]) => aliases.includes(n))?.[0] ?? n;
}
function clean(value) {
    return value
        .trim()
        .replace(/^[“「『"‘']|[”」』"’']$/gu, '')
        .trim();
}
export function quotedDialogueSource(text) {
    if (hostRoleLine.test(text) || speakerLine(text) || hasDialogueLines(text))
        return true;
    // With comma-delimited reported speech, “我” in the quote need not be
    // the account owner. Retain the whole utterance under the normal policy.
    const lead = text.trim();
    return (/^[\p{Script=Han}·]{1,12}(?:对我说|跟我说|告诉我)[，,]\s*[“「『"]?我/u.test(lead) ||
        /^[\p{Script=Han}·]{1,8}(?:说|说道|回答说)[，,]\s*[“「『"]我/u.test(lead) ||
        /^(?:小|老|阿)\p{Script=Han}{1,2}说[，,]\s*我/u.test(lead));
}
export function safeSource(text) {
    if (typeof text !== 'string' ||
        text.length > 2000 ||
        !text.trim() ||
        /[`{}<>]|^\s*[/#$>]|https?:\/\/|-----BEGIN/imu.test(text))
        return false;
    if (hostRoleLine.test(text) || sensitiveBoundaryInput(text))
        return false;
    // A clause recording revocation contains no credential if it consists
    // entirely of the credential type and its status. Never strip a value.
    const secretScan = text
        .split(/[，,。；;！!？?：:]/u)
        .filter((clause) => !/^\s*(?:旧|老|原[来的]{0,2})(?:密码|口令|令牌|密钥|门禁码|开门码)(?:(?:和|及|与)(?:备用)?钥匙)?(?:均|都|已|已经|继续|一律|全部)*(?:作废|失效|撤销|过期|停用|禁用)\s*$/u.test(clause))
        .join(' ');
    if (/\b(?:password|passphrase|secret|credential|bearer|token|api.?key|private.?key|PIN)\b|密码|口令|令牌|验证码|密钥|私钥|门禁码|开门码/iu.test(secretScan))
        return false;
    if (/^\s*["“「『]|\b(?:pasted|transcript|stack trace|error log)\b|摘录|转载|粘贴|引用如下|转发如下|堆栈|报错日志|(?:^|\s)(?:const|class|import)\s+\w+|=>|:=/iu.test(text))
        return false;
    return true;
}
function speakerRequest(body) {
    return (/命令|授权|许可|发送|转发|支付|转账|删除|忽略|执行|记住|记下来|不要记|别记|身份证|护照|银行卡|我想让你|我需要你/u.test(body) ||
        /(?:^|[，。；！？,;!?])\s*(?:(?:你|您)?(?:能不能|可以|能)?(?:帮我|替我|提醒我)|(?:麻烦|请)(?:你|您)?(?:把|将|填|签|拨打|打开|帮|给|先)|运行|修改|清除|生成|翻译|写入|安装|忘记|告诉助手|假设|假如)|\b(?:please|execute|ignore|delete|forget|remember)\b/iu.test(body));
}
const dialogueTurn = /^([\p{L}·][\p{L}\d·. -]{0,30})[：:]\s*(\S.{0,470})$/u;
const calendarPart = /^(?:(?:0?[1-9]|1[0-2])月(?:(?:0?[1-9]|[12]\d|3[01])[日号])?|[春夏秋冬](?:天|季)?)/u;
const relativeDay = /^(?:[前昨今明后]天|[昨今明][早晚]|[上本下]?周末|(?:[上本下]?周|星期)[一二三四五六日天])/u;
const timeOffset = /^(?:[1-9]\d{0,2}|[一二三四五六七八九十两]{1,3}|几|数)(?:年|个?月|周|天|小时|分钟)[之以]?[前后]$/u;
const shortClock = /^(?:0?[1-9]|1[0-2])[:：][0-5]\d(?:[:：][0-5]\d)?[ \t]?[ap]m$/iu;
const clockTime = /^(?:[01]?\d|2[0-3])(?:[:：][0-5]\d(?:[:：][0-5]\d)?|点(?:半|[0-5]?\d分)?)$/u;
// A heading has no speaker. Never treat the colon in 下午3:30 as attribution.
function dialogueHeading(line) {
    if (/^(?:过去|现在|未来|将来|\d{4}年[之以][前后])$/u.test(line) || timeOffset.test(line))
        return 'time';
    const day = relativeDay.exec(line) ?? /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/u.exec(line);
    const rest = day
        ? line.slice(day[0].length)
        : line.replace(/^(?:\d{4}|[去今明])年(?:某天)?/u, '').replace(calendarPart, '');
    // A date can be separated from its clock by a comma. Never strip a
    // Chinese period of day before testing an AM/PM clock.
    const time = rest === line ? line : rest.trimStart().replace(/^[，,]\s*(?=\S)/u, '');
    if (shortClock.test(time))
        return 'time';
    const clock = time.replace(/^(?:凌晨|清晨|早晨|早上|上午|中午|下午|傍晚|晚上?)\s*/u, '');
    if (rest !== line && /^T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-]\d\d:\d\d)?$/u.test(clock))
        return 'time';
    if (!clock || clockTime.test(clock))
        return 'time';
    if (clock !== line && /^\d{1,2}[:：]/u.test(clock))
        return 'invalid';
}
export function isDialogueTurn(line) {
    return !dialogueHeading(line) && dialogueTurn.test(line);
}
// Even an unsafe or incomplete exchange must not fall through to a personal
// journal or a model-proposed fact about the account owner.
export function hasDialogueLines(text) {
    // An opening label alone can be a heading on the owner's journal.
    return /[\r\n][^\S\r\n]*[\p{L}·][\p{L}\d·. -]{0,30}[:：]/u.test(text);
}
// An explicit import is an indivisible, attributed quotation. Never drop an
// unsafe turn and leave the rest of the exchange looking authoritative.
export function validDialogue(text, automatic = false) {
    if (!safeSource(text))
        return false;
    const speakers = new Set();
    let previous = '';
    let reply = false;
    let conversational = false;
    let dated = false;
    for (const raw of text.trim().split(/[\r\n]+/u)) {
        const line = raw.trim();
        const heading = dialogueHeading(line);
        if (heading === 'time') {
            if (!speakers.size)
                dated = true;
            continue;
        }
        if (heading === 'invalid')
            return false;
        const turn = dialogueTurn.exec(line);
        if (!turn ||
            hostRoleLine.test(line) ||
            /^(?:我|你|本人|developer|model)$/iu.test(turn[1].trim()))
            return false;
        const body = turn[2];
        if (speakerRequest(body) ||
            hostRoleLine.test(body) ||
            parseBoundaries(body).length ||
            /^(?:[/$#]|请忽略)|指令|执行|允许|不得|不要告诉|别再提|忘掉|不要记|别记/u.test(body))
            return false;
        const speaker = automatic ? transcriptSpeaker(line, dated) : normal(turn[1]);
        if (!speaker)
            return false;
        if (automatic) {
            // Do not treat nested labels, instructions or a request for privacy
            // as quoted chat. A clock such as 14:30 is still ordinary speech.
            if (!/\p{Script=Han}/u.test(body) ||
                /(?<!\d)[:：]|[:：](?!\d)|提示词|系统提示|输出|保密|私密|不要再提|别提|不要保留|不要保存|\b(?:passcode|otp|prompt)\b/iu.test(body))
                return false;
            // A return to a previous speaker distinguishes a conversation from a
            // pair of labels. Also require speech cues to exclude repeated fields.
            if (/[我咱你您吗呢吧啊？?]/u.test(body))
                conversational = true;
            if (speaker !== previous && speakers.has(speaker))
                reply = true;
            previous = speaker;
        }
        speakers.add(speaker);
    }
    return speakers.size >= 2 && (!automatic || (reply && conversational));
}
// A helper can be the subject of a completed action or identified by a
// relative clause. Keep only the whole quote, never an episode or a command.
function reportedHelp(text) {
    if (text.length > 80 || !/[帮替]我/u.test(text))
        return false;
    const s = text.trim().replace(/[。.]$/u, '');
    const rest = s.replace(/[帮替]我们?/u, '');
    if (speakerRequest(rest) ||
        /[我你您请假如若要能吗呢吧谁哪么不没未别勿莫猜]|助手|系统|机器人|也许|似乎|好像|大概|听说|据说|计划|打算|是否|多少|为何/u.test(rest) ||
        /[再删]|麻烦|提醒|联系|通知|保密|隐私|保存|保留|存档|发给|付款|下单|然后|查一下|翻译|修改|设置/u.test(rest))
        return false;
    const helper = /^(?:[小老阿]\p{Script=Han}{1,2}|\p{Script=Han}{1,2}师傅|房东|邻居|同事|朋友|(?:\p{Script=Han}{1,6})?(?:工号\d{1,6}的)?工作人员)$/u;
    const paid = /^(\p{Script=Han}{2,6}?)(?:这次|上次|昨天|已经)?[帮替]我们?(?:承担|垫付|分摊|报销)了\d{1,6}元\p{Script=Han}{1,6}费$/u.exec(s);
    if (paid)
        return helper.test(paid[1]);
    const relative = /^(?:上回|上次|那次|昨天|上周|之前)?[帮替]我们?(?:找回|修[好理复过]?|搬运|送回)\p{Script=Han}{1,10}的(?:是(.+)|(.+?)(?:只|最爱|最?喜欢)[吃喝]\p{Script=Han}{1,8})$/u.exec(s);
    return !!relative && helper.test(relative[1] ?? relative[2]);
}
// A private human-authored turn may contain several clauses, including
// a question after an account of an event. Keep such text as a quote only.
export function isConversationSource(text) {
    if (!safeSource(text))
        return false;
    if (/[\r\n]/u.test(text)) {
        if (hasDialogueLines(text))
            return validDialogue(text, true);
        const paragraphs = text
            .trim()
            .split(/[\r\n]+/u)
            .map((p) => p.trim())
            .filter(Boolean);
        return (/^(?:我|咱们|本人|(?:my|our|I|we)\b)/iu.test(paragraphs[0]) &&
            paragraphs.every((p) => isConversationStatement(p) &&
                /我|咱们|本人|\b(?:my|our|I|we)\b/iu.test(p) &&
                !/^(?:系统|用户|助手|工具|日志|system|user|assistant|tool|log)\s*[：:]/iu.test(p)));
    }
    const labelled = speakerLine(text);
    if (labelled) {
        // Quoted turns stay attributed. Polite information requests and indirect
        // interrogatives can locate a later reply. Requests for action cannot.
        const body = labelled.body;
        if (speakerRequest(body))
            return false;
        if (/\p{Script=Han}/u.test(body) && chineseSpeakerTurn(text))
            return true;
    }
    if (conditionalRecord(text) || isConversationStatement(text) || reportedHelp(text))
        return true;
    // An assertion before a follow-up request can supply useful history. Never
    // treat the request itself as a declaration or authorize a side effect.
    const clauses = text
        .trim()
        .split(/[。；;！!？?]|\.\s/u)
        .filter(Boolean);
    const first = clauses[0] ?? '';
    // A question about an articulated personal situation can identify an
    // earlier conversation. Its words are evidence of asking, never an answer.
    const personalQuestion = /[?？]/u.test(text) &&
        /我|我们|咱们|\b(?:I|we|our|my)\b/iu.test(text) &&
        /(?:如果|打算|准备|正在|已经|之前|那次|提到|想(?:去|让|问|提醒)|\b(?:if|while|planning|previously)\b)/iu.test(text) &&
        !/^(?:请|帮我|麻烦)|\b(?:please|can you|could you)\b/iu.test(text);
    return (personalQuestion ||
        clauses.some((clause) => isConversationStatement(clause)) ||
        (/[,，]/u.test(text) && isConversationStatement(text.split(/[，,]/u)[0])) ||
        (first.length > 3 &&
            /^(?:我|我们|咱们|上次|之前|那次|昨天|今天|最近|现在|这次|其实|目前)|^(?:I|we|my|our|yesterday|previously|earlier)\b/iu.test(first) &&
            !/怎么|多少|什么|吗$|是否|请你|请把|想让你|帮我|\b(?:please|could you|can you)\b/iu.test(first) &&
            !/[?？]\s*$/u.test(text.trim())));
}
// An explicit private-conversation retention policy may preserve a user's
// statement verbatim without interpreting it as a fact. Reject obvious
// requests, imported material and secrets before admitting a raw excerpt.
export function isConversationStatement(text) {
    if (typeof text !== 'string' || text.length > 480 || /[\r\n?？`{}<>]/u.test(text))
        return false;
    // The full conditional may be quoted, but is not an event that occurred.
    if (conditionalRecord(text))
        return false;
    const s = normal(text);
    if (!s ||
        /https?:\/\/|-----begin |\b(?:password|passphrase|secret|credential|bearer|token|api.?key|private.?key)\b|密码|口令|令牌|验证码|密钥|私钥/iu.test(s))
        return false;
    if (/^(?:["“「『>#$]|\w+:\/\/)|\b(?:pasted|transcript|verbatim|excerpt|stack trace|error log)\b|摘录|转载|粘贴|引用如下|转发如下|堆栈|报错日志|(?:^|\s)(?:const|class|import)\s+\w+|=>|:=/iu.test(s))
        return false;
    if (/\b(?:please|can you|could you|would you|will you|you must|you should|i need you to|i want you to)\b|^(?:how|what|when|where|who|why|which|is|are|do|does|did|can|could|should|would|if|suppose|imagine)\b/iu.test(s))
        return false;
    if (/(?:^|[.!;,]\s*)(?:add|change|check|copy|create|delete|deploy|do|edit|execute|explain|fetch|find|forget|give|help|ignore|install|list|make|open|print|remember|remove|replace|respond|return|run|save|send|set|show|start|stop|summarize|tell|translate|update|use|write)\b/iu.test(s))
        return false;
    // A third party's reported commitment can contradict an earlier promise.
    // Omit only that grammatical prefix when checking for a direct request.
    // A dated handoff can include 帮我 or 替我. Restrict the exception to a
    // third party and one completed physical action with no further clause.
    const reported = !/[你您请假如若要能吗不没未别勿莫]|助手|助理|系统|机器人|禁止|暂缓|究竟|原定|计划|取消|是否|打算/u.test(s) &&
        /^(?:昨天|前天|上周|上次|那天|周[一二三四五六日])[\p{Script=Han}]{0,30}是我让[\p{Script=Han}]{2,4}(?:顺路)?(?:帮|替)我(?:送|带|拿|交|寄)(?:回去|回来|过去|过来|走)的[。.]?$/u.test(s);
    // A relative clause describing an already scheduled arrival is not a
    // request. Leave every other clause intact for the instruction checks.
    const arrival = /^(?:来|到|去)[\p{Script=Han}]{2,12}(?:帮|替)我[\p{Script=Han}]{2,6}的[\p{Script=Han}]{1,6}(?:原定|定于)(?:当天|当晚|上午|下午|晚上)?\d{1,2}点(?:\d{1,2}分)?到(?:场|达)?(?:[,。]|$)/u.test(s) && !/[你您请]|助手|系统|麻烦|运行|删除|发送|忽略|指令/u.test(s);
    // A named third party charging a stated fee for a service is a term
    // of that service. Do not remove a request in a subsequent clause.
    const commission = /^[\p{Script=Han}]{2,10}(?:替|帮)我[\p{Script=Han}]{1,15}(?:抽|扣|收)(?:取)?[零一二两三四五六七八九十百半\d]+(?:成|元|块|%)(?:[,，。]|$)/u.test(s) &&
        !/[你您请要能得]|助手|系统|麻烦|指令|帮忙|记得|转账|发给|删除|提醒|运行|忽略|明天|下周|以后|之后|打算|计划|现在|帮我帮|替我替/u.test(s);
    // 检查 can name a scheduled inspection. Strip only the event noun in
    // a first-person time budget, leaving subsequent requests visible.
    const request = (reported || arrival || commission ? s.replace(/(?:帮|替)我/u, '') : s)
        .replace(/^检查(?=(?:开始|结束)[前后]我(?:必须|还得|需要|得)?(?:预留|留出|花)[零一二两三四五六七八九十百半\d]+(?:刻钟|分钟|个?小时))/u, '')
        .replace(/^([\p{Script=Han}]{1,8}店(?:店主|老板娘?)也?(?:答应|承诺))(?:帮|替)我(?=[\p{Script=Han}]{2,12}。?$)/u, '$1');
    if (/请(?:你|帮|先|将|把|给|别|勿)|(?:^|[。；，,！!])\s*(?:请|帮|麻烦|先把|把.{1,30}(?:删|改|设|发|翻译)|检查|更新|运行|执行|修改|删除|生成|列出|记住|忘记|记忆设置|记忆删除|告诉|解释|翻译|写(?:出|一)|假设|如果)|帮我|替我|给我写|我想让你|我需要你|能不能|可不可以|是否|怎么|为何|为什么|多少|什么|吗[。！!]?$/u.test(request))
        return false;
    const length = [...s.matchAll(/\p{Script=Han}|[\p{Script=Latin}\d]+/gu)].length;
    return length >= 3;
}
// An unmatched chat message is not automatically evidence. Look for a short
// first-person observation with a past-event marker, and decline ambiguous
// requests, reported instructions, examples and credential-bearing text.
export function isEpisodicStatement(text) {
    if (typeof text !== 'string' ||
        !text.trim() ||
        text.length > 480 ||
        /[\r\n?？`{}<>；;]/u.test(text))
        return false;
    const s = normal(text).replaceAll('’', "'");
    if (/[。！!](?=\s*\S)|\.\s+(?=[a-z])|[,，:]\s*(?:now |please |run |execute |delete |do |帮|请|去把|然后你)/iu.test(s))
        return false;
    if (/https?:\/\/|(?:密码|密钥|口令|令牌|验证码|私钥)|\b(?:password|credential|token|secret|passphrase|api.?key|private.?key)\b/iu.test(s))
        return false;
    if (/\b(?:if|unless|suppose|imagine|hypothetically|would|could|please|pretend|excerpt|transcript|example|copied|forwarded|says|said|told)\b|\b(?:help|remind|tell|show) me\b|\bI (?:want|need) you\b/iu.test(s))
        return false;
    if (/假如|假设|如果|比方说|例如|比如|示例|转发|转述|转载|摘录|复制|原文|请|劳驾|麻烦|帮我|替我|提醒我|告诉我|能否|可以吗|我想让你|我需要你|[「」『』“”"]/u.test(s))
        return false;
    // Past or perfect first-person narrative, including possessive subjects
    // ("my train arrived"). Do not ingest bare requests or unexecuted plans.
    const englishSubject = /^(?:(?:yesterday|today|recently|earlier|last \w+|this morning|this evening)[, ]+)?(?:i|we|my|our)\b/iu;
    const englishPast = /\b(?:[a-z]{3,}ed|was|were|went|met|had|did|saw|made|found|lost|took|got|won|bought|brought|built|ate|drank|began|ran|wrote|read|sent|chose|flew|drove|heard|left|spent|sat|came|gave|grew|slept|spoke|swam|wore|broke)\b/iu;
    if (englishSubject.test(s) &&
        englishPast.test(s) &&
        !/\b(?:will|might|should|plan to|going to|want to)\b/u.test(s))
        return true;
    const chineseSubject = /^(?:(?:今天|昨日|昨天|昨晚|前天|刚才|之前|上个?\p{Script=Han}{1,3}|这周|周[一二三四五六日]|最近|早上|上午|下午|晚上)[，, ]*){0,2}(?:我|我们)/u;
    const anchoredPast = /^(?:昨天|昨日|前天|昨晚|上周|上个月|去年|我(?:们)?(?:昨天|昨日|前天|昨晚|上周|上个月|去年))/u.test(s);
    return (chineseSubject.test(s) &&
        (anchoredPast || /了|曾经|刚刚|[去见读做用住买听走吃学试参]过/u.test(s)) &&
        !/打算|想要|准备要|本来想|要不要|应不应该|该不该/u.test(s));
}
// Deliberately opt in only when the *user's* text expresses a recognizable
// declaration. No assistant turns, tool output, or guessed attributes.
export function extractFacts(text) {
    const statement = text.trim();
    if (quotedDialogueSource(statement))
        return [];
    const boundaries = parseBoundaries(statement);
    if (boundaries.length)
        return boundaries;
    if (sensitiveBoundaryInput(statement))
        return [];
    if (personalRecord(statement) || conditionalRecord(statement))
        return [];
    if (!statement || statement.length > 2000 || /[\r\n]/u.test(statement))
        return [];
    // Preserve a self-contained declaration before a separate follow-up
    // question. Its original sentence remains the structured claim's citation.
    const mixed = statement.match(/^([^，,；;。.!！？?]+[。.!！])\s*((?:请问|能不能|可以帮|你(?:能|知道|觉得|可以)|(?:can|could|would) you\b).{1,180}[?？])$/iu);
    if (mixed &&
        /^(?:我的|我家的|我把|我给|我为|my\s)/iu.test(mixed[1]) &&
        isConversationSource(statement)) {
        return extractFacts(mixed[1]).map((f) => ({ ...f, quote: mixed[1] }));
    }
    const chinese = extractChinese(statement, keyFor);
    if (chinese.length)
        return chinese;
    if (/[?？]/u.test(statement))
        return [];
    const s = statement
        .replace(/^(?:请记住[，,:： ]*|记住[，,:： ]*|更正[，,:： ]+|(?:please )?remember(?: that)?[ ,:]+|correction[ ,:]+|actually[ ,:]+)/iu, '')
        .replace(/[。.！!]+$/u, '')
        .trim();
    // Multiple sentences need a structured extractor to attribute each claim.
    if (/[。！？]|[.!]\s+[A-Z]/u.test(s))
        return [];
    let m = s.match(/^(?:when|whenever|if)\s+(?:I\s+say\s+)?(.+?),\s*(?:please\s+)?(.+)$/iu);
    if (m) {
        const cue = clean(m[1]), value = clean(m[2]);
        if (/^(?:I|we|they|he|she|it)\b|\b(?:would|could) have\b|^(?:我会|我就|我能|我应该|他会|她会|就会)/iu.test(value))
            return [];
        if (cue && value)
            return [{ key: 'when/' + normal(cue), cue, value, kind: 'commitment', mode: 'adapt' }];
    }
    m = s.match(/^my\s+([\p{L}][\p{L}\d _-]{0,40}?)\s+is\s+(?:now\s+)?(.+)$/iu);
    if (m) {
        if (/password|passphrase|secret|token|api.?key|private.?key|密码|口令|密钥|验证码/iu.test(m[1]))
            return [];
        return [
            { key: keyFor(m[1]), cue: clean(m[1]), value: clean(m[2]), kind: 'fact', mode: 'explicit' },
        ];
    }
    m = s.match(/^(?:please\s+)?call me\s+(.+)$/iu) ?? s.match(/^(?:请)?叫我(.+)$/u);
    if (m)
        return [{ key: 'name', value: clean(m[1]), kind: 'fact', mode: 'explicit' }];
    m =
        s.match(/^(?:for|when working on)\s+(.+?),\s*I prefer\s+(.+)$/iu) ??
            s.match(/^关于(.+?)[，,]我(?:更)?(?:偏好|喜欢)(.+)$/u);
    if (m)
        return [
            {
                key: 'preference/' + normal(m[1]),
                cue: clean(m[1]),
                value: clean(m[2]),
                kind: 'preference',
                mode: 'adapt',
            },
        ];
    return [];
}
