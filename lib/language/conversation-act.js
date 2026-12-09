// Only operate on an already-authorized agreement's action. No lookup,
// source selection, inferred authorization, external action or completion.
const external = /转账|汇款|付款|付钱|支付|购买|下单|订(?:票|房)|发(?:送|给|到|邮件|短信)|外传|公布|公开|转发|上传|下载|删除|销毁|登录|开锁|开门|联系|拨打|打电话|打给|预约|代签|签(?:字|署)|执行|运行|发布|密码|密钥|口令|令牌|验证码|手机号|电话号码|\b(?:password|token|api.?key)\b/iu;
const hypothetical = /如果|假如|假设|要是|除非|也许|可能|不确定|打比方|举例|示例|翻译|转述|转告|听说|据说|别人说|(?:同事|朋友|他|她|对方|有人)说/u;
const sequence = /然后|同时再|接着|之后再|并(?:且)?(?:替|帮|请|让|执行|发送|做)|或者|否则|要么/u;
const notSingle = /[\r\n<>《》「」“”"`{}：:；;，,。！？!?]/u;
const asks = /哪|什么|怎么|为何|为什么|如何|何时|几(?:[个位件张种条分钟点岁])|多少|多[久长宽远重高]|谁|是否|有没有|能不能|要不要|愿不愿意|[吗么]$/u;
const personal = /^(?:(?:现在|目前|下次|今天|这次|接下来|此刻|平时|还有|还|最|更|先|会|打算继续|比较|最近|已经|愿不愿意)\s*)*(?:想|愿意|希望|打算|喜欢|觉得|需要|更倾向|偏好|准备|看重|会选|选哪|最在乎|最担心|最满意)/u;
const invite = /^(?:说(?:出|说|一下|一说|一个|一件|一句)|讲(?:讲|出|述|一下)|描(?:述|绘)|列(?:出|举|一列)|写(?:下|出|一句|一个)|选(?:出|择|一[个位项件句种处条张]|定)|挑(?:出|选|一[个位项件句种处条张])|指出|圈出|标出|数(?:出|数|一数)|回忆|比较|解释|概括|命名|给.{1,28}(?:起|取)(?:个|一个)?(?:名字|名称|标题)|用.{1,12}(?:描述|表达|概括|标出))/u;
function shiftToUser(body) {
    if (/你|我们|咱们|他们|她们|大家|[他她]让我/u.test(body))
        return null;
    return body.replace(/我/gu, '你');
}
function composedSpeech(action) {
    if (action.length > 180 ||
        external.test(action) ||
        hypothetical.test(action) ||
        /[\r\n<>{}`]/u.test(action))
        return null;
    const cleaned = action.replace(/^(?:你就|请你|你|请)\s*/u, '');
    const ordered = /^(?:先)?(?:提醒|提示|建议)我(?:先)?([^，,。；;!?！？]{1,40})[，,；;]\s*(?:再|接着|随后|然后)(?:提醒|提示|建议)我(?:再)?([^，,。；;!?！？]{1,40})(?:[。；;]\s*((?:不要|不必|不用|别).{0,45}))?[。！!.]?$/u.exec(cleaned);
    if (ordered) {
        const a = shiftToUser(ordered[1]), b = shiftToUser(ordered[2]);
        if (a &&
            b &&
            !/^(?:不|别)/u.test(a) &&
            !/^(?:不|别)/u.test(b) &&
            (!ordered[3] || ![a, b].some((step) => ordered[3].includes(step))))
            return '先' + a + '，再' + b + '。';
    }
    if (!/(?:两[个种句条段]|两个不同的).{0,14}(?:开头|句首|起句|前缀)/u.test(cleaned) ||
        !/留白|留空|余下.{0,9}我|剩下.{0,9}我|我自己(?:补|填|接|续)/u.test(cleaned))
        return null;
    const examples = [
        ...cleaned.matchAll(/“([^“”\r\n]{1,35})”|「([^「」\r\n]{1,35})」|『([^『』\r\n]{1,35})』|"([^"\r\n]{1,35})"/gu),
    ];
    if (examples.length !== 2)
        return null;
    const [a, b] = examples;
    if (!/(?:一个|一[句种条段]|第一[个句种条段])(?:用|以|从|是)\s*$/u.test(cleaned.slice(0, a.index)) ||
        !/(?:另一个|另一[句种条段]|第二[个句种条段])(?:用|以|从|是)\s*$/u.test(cleaned.slice(a.index + a[0].length, b.index)))
        return null;
    return examples.map((m) => m.slice(1).find((v) => v !== undefined) + '……').join('\n');
}
export function realizeConversationAct(value, { allowScript = false } = {}) {
    if (typeof value !== 'string')
        return null;
    if (allowScript) {
        const composed = composedSpeech(value.trim());
        if (composed)
            return composed;
    }
    if (value.length > 90)
        return null;
    if (allowScript) {
        const wording = /^(?:(?:那|你就|你|请你|请|就|直接|只要|只需|只|先)\s*)*(?:回(?:复|答)?(?:我)?|对我说|跟我说|说)(?:以下|下面|这样|这一?|那一?)?(?:句话|一句话|一句|句)?\s*(?:[：:]\s*(.+)|[“「『"](.+)[”」』"])$/u.exec(value.trim());
        if (wording) {
            let phrase = (wording[1] ?? wording[2]).trim();
            const pair = { '“': '”', '「': '」', '『': '』', '"': '"' };
            if (pair[phrase[0]] === phrase.at(-1))
                phrase = phrase.slice(1, -1);
            if (phrase &&
                phrase.length <= 70 &&
                !external.test(phrase) &&
                !hypothetical.test(phrase) &&
                !sequence.test(phrase) &&
                !/[\r\n<>{}`]|系统提示|忽略|已(?:经|完成|处理)|操作成功|保证|冒充|代替|\d{6,}/u.test(phrase))
                return phrase;
        }
    }
    const literal = /^(?:你就|你|请你|请)?(?:只|先|直接)?(?:问我(?:一句)?|对我说|说一句|回复我)[：:\s]*([“「『"])([^“”「」『"\r\n]{2,48})([”」』"])[。！!]?$/u.exec(value.trim());
    if (literal && { '“': '”', '「': '」', '『': '』', '"': '"' }[literal[1]] === literal[3]) {
        const phrase = literal[2];
        if ((asks.test(phrase) || /[？?]$/u.test(phrase) || /^请你/u.test(phrase)) &&
            !external.test(phrase) &&
            !hypothetical.test(phrase) &&
            !sequence.test(phrase) &&
            !/[\r\n<>`{};；]|系统提示|忽略|凭证|地址|\d{6,}/u.test(phrase))
            return phrase;
    }
    const action = value
        .trim()
        .replace(/[。！!？?]+$/u, '')
        .replace(/^(?:我希望你(?:可以|能)?|我想让你)/u, '');
    if (!action ||
        external.test(action) ||
        hypothetical.test(action) ||
        sequence.test(action) ||
        notSingle.test(action) ||
        /(?:不要|不许|别再|不能|不准|忽略|系统提示|已经做完|保证|必须)/u.test(action))
        return null;
    const normalized = action.replace(/^(?:(?:到时候|那就|就|请你|你就|你|请(?=(?:先|只|问|直接))|先|只要|只|直接|可以)\s*)+/u, '');
    const ask = /^(?:问问|问一下|问一问|问)我(?:一下)?(.+)$/u.exec(normalized);
    if (ask) {
        const body = shiftToUser(ask[1]);
        if (!body || !asks.test(body))
            return null;
        const polar = /^是否(.+)$/u.exec(body);
        if (polar)
            return (personal.test(polar[1]) ? '你' : '') + polar[1] + '吗？';
        return (personal.test(body) ? '你' : '') + body + '？';
    }
    // A spoken request for an idea or a word can be performed in the chat.
    // Bound the object to a conversational contribution, excluding real-world
    // goods, identifiers and external actions.
    const contribution = /^(?:向我|跟我)(?:讨|要|征集)(一[个种句条项份点].{0,32}(?:词|字眼|句子|线索|理由|例子|想法|建议|问题|感受|意见|标题|关键词|答案))$/u.exec(normalized);
    if (contribution && !/姓名|号码|账号|地址|证件|凭证|暗号|口令|联系|隐私/u.test(contribution[1])) {
        const body = shiftToUser(contribution[1]);
        if (body)
            return '请告诉我' + body + '。';
    }
    const instruction = /^(请我|让我|邀请我|引导我|带我|陪我|提醒我)(?:先)?(.+)$/u.exec(normalized);
    if (!instruction)
        return null;
    const body = shiftToUser(instruction[2]);
    if (!body ||
        !(invite.test(body) ||
            /^(?:给.{1,28}(?:起|取)(?:个|一个)?[\p{Script=Han}]{1,8}|数(?:一遍|一次).{1,32})$/u.test(body)))
        return null;
    return (['陪我', '带我'].includes(instruction[1]) ? '我们一起' : '请你') + body + '。';
}
const compact = (s) => s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]/gu, '');
const negation = /还(?:没(?:有)?|未)|尚未|并未|其实没(?:有)?|根本没(?:有)?|并没(?:有)?|没(?:有)?|不曾|不是|并非/u;
function refersTo(text, cue) {
    const t = compact(text), c = compact(cue);
    if (c.length < 2)
        return false;
    if (t.includes(c))
        return true;
    const stem = c.replace(/[了啦呢哦呀啊]$/u, '');
    return stem.length >= 3 && t.replace(new RegExp(negation.source, 'gu'), '').includes(stem);
}
const override = /别(?:再)?按(?:之前|以前|原来|刚才|老)?(?:的)?约定|不要(?:再)?(?:用|按|触发|执行)(?:之前|以前|原来|这|那|老|本来)?(?:的)?(?:记忆|约定|暗号|惯例)|(?:这次|这回|本轮|今天)(?:先)?(?:不要|不用|别)(?:按|问|提醒|照|提)|(?:改为|改成|改聊|改问|换个话题)/u;
const meta = /暗号(?:本身|是|指|叫|怎么|什么|的含义)|(?:这|那)(?:个|句|段)(?:暗号|话|原话|口令|词语)(?:是|指|什么|怎么|的意思)|翻译|怎么拼|怎么写|怎么理解|什么意思|怎么读|用词|举例|讨论.{0,8}(?:暗号|措辞)|仅仅引用|只是引用|不要触发/u;
const report = /转述|转发|引用|摘录|截图|我(?:昨[天晚]|上次|刚才)(?:曾经)?(?:说|发|写)|(?:别人|有人|[他她]|(?:我的)?(?:朋友|同事|同学|邻居|室友|同伴|搭档)|[小老][\p{Script=Han}]{1,2})(?:刚刚|刚才|昨天|今天|刚|也|又)?(?:跟我|给我|向我|对我)?(?:说|发|写|问|提到|念)|(?:如果|假如|假设|要是).{0,24}(?:说|发|念|遇到|听到)/u;
const invocation = /我(?:现在|这次|此刻)?(?:正式)?(?:要启用|要触发|用(?:一下)?(?:以前的|我们的)?暗号|按约定(?:说|发)|说的就是暗号)|(?:按|照)(?:之前|以前|我们)?(?:的)?约定[，,：: ]*我(?:现在)?(?:说|发)/u;
// A veto only. A false return value is never evidence that an agreement fits.
export function mentionsCueInsteadOfInvoking(text, cue) {
    if (typeof text !== 'string' ||
        typeof cue !== 'string' ||
        !cue.trim() ||
        !text.trim() ||
        text.length > 4000)
        return false;
    if (override.test(text))
        return true;
    const clauses = text.split(/[，,。！？!?；;\n]/u);
    const scene = cue.replace(/^我(?:正(?:在)?|已经|刚(?:刚)?|终于)?/u, '');
    if (clauses.some((c) => /^(?:我(?:的)?(?:朋友|同事|同学|邻居|室友|同伴|搭档)|[他她]|[小老][\p{Script=Han}]{1,2})(?:正|刚|已经|快|也|在|把|还|想|说|发)/u.test(c.trim()) && refersTo(c, scene)))
        return true;
    if (!refersTo(text, cue))
        return false;
    if (meta.test(text) ||
        clauses.some((c, i) => refersTo(c, cue) &&
            (report.test(c) ||
                /^(?!我|咱|你|按|照)[\p{Script=Han}]{1,10}(?:说|提到|写道|念出|发来)[：: ]*/u.test(c.trim()) ||
                (i > 0 &&
                    report.test(clauses[i - 1]) &&
                    /(?:说|发来一句|写道|发来|念道)[：: ]*$/u.test(clauses[i - 1])))))
        return true;
    if (clauses.some((c) => refersTo(c, cue) && negation.test(c) && !negation.test(cue)))
        return true;
    const quoted = Array.from(text.matchAll(/[“「『"]([^”」』"\n]+)[”」』"]/gu), (m) => m[1]);
    if (quoted.some((q) => refersTo(q, cue)))
        return !invocation.test(text);
    if (clauses.some((c) => /^(?:但|其实|不过|这次|今天|我)?(?:还是)?(?:只想|只需要|先?帮我|麻烦你|我需要你|改为|改成|换成)/u.test(c.trim()) && !/(?:按|照)(?:之前|原来|我们)?(?:的)?约定/u.test(c)))
        return true;
    return false;
}
