import { extractChinese, withdrawnPreference } from './chinese.js';
import { hostRoleLine, speakerLine } from './speaker-line.js';

interface BoundaryState {
  key?: string;
  cue?: string;
  kind?: string;
  value: string;
}

interface PolicyClauses {
  op: string;
  subject: string;
  parts: string[];
}

export interface BoundaryFact extends BoundaryState {
  key: string;
  cue: string;
  kind: 'boundary';
  mode: 'explicit';
  quote: string;
  startDate?: string;
}

// An input is one authenticated user's statement. Identity, audience, source
// provenance and effective intervals are enforced by the caller's state store.
const dateSpec = '(?:明天|后天|\\d{4}[-年]\\d{1,2}[-月]\\d{1,2}日?)';
const schedule = new RegExp('^(?:从|自)?(' + dateSpec + ')(?:开始|起|生效)[，,：: ]*', 'u');
export const credential =
  /门禁(?:密码|码)|开门(?:密码|码)|门锁(?:密码|码)|门码|取件码|验证码|口令|密码|令牌|私钥|密钥|通行码|PIN\b|password\b|passphrase\b|api[ _-]?key\b|token\b/iu;
const phone = /手机(?:号码|号)|联系电话|电话号码|电话|(?:旧|老|备用|联系|紧急)号码/u;
const opaqueLiteral =
  /\b(?:Bearer|secret|credential|private[ _-]?key)\b|\b[a-z\d._%+-]+@[a-z\d.-]+\.[a-z]{2,}\b|[a-z\d_-]{24,}/iu;
const longNumber = /(?:\+?\d[\s()-]*){7,}/u;
const isoDate =
  /(?<![a-z\d_+-])((?:19|20)\d\d)-(\d\d)-(\d\d)(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?(?![a-z\d_+-])/giu;
const canonicalSensitive = new RegExp(
  '^(?:自(' +
    dateSpec +
    ')起，)?(?:(?:旧(门禁码|密码|凭证|密钥|电话号码)已作废)|(?:已停止使用旧(门禁码|密码|凭证|密钥|电话号码))|(?:禁止(分享|保留)(电话号码)))(?:；(?:进门前|联系前|后续)仍须(?:本人|对方)(?:书面|当面|明确)确认)?[。]?$',
  'u',
);
function unsafeLiteral(text: string): boolean {
  const value = text.replace(schedule, '');
  if (opaqueLiteral.test(value)) return true;
  if (!longNumber.test(value)) return false;
  // A calendar date in a private journal is common. Keep numeric sequences
  // adjoining it, malformed dates, and all labelled credentials protected.
  const withoutDates = value.replace(isoDate, (whole, y, m, d, index) => {
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (
      date.getUTCMonth() + 1 !== Number(m) ||
      date.getUTCDate() !== Number(d) ||
      /[+\d][\s()-]*$/u.test(value.slice(0, index)) ||
      /^[\s()-]*\d/u.test(value.slice(index + whole.length))
    )
      return whole;
    return '#';
  });
  return longNumber.test(withoutDates);
}
// A time range for a video call can be stored as an activity. Match the
// entire sentence, never remove a contact label from arbitrary prose.
const callTime =
  '(?:上午|早上|下午|晚上|中午)?(?:[一二两三四五六七八九]|十[一二]?)点(?:半|(?:零?[一二三四五六七八九]|[二三四五]?十[一二三四五六七八九]?)分)?';
const callDay = '(?:[上下本这]?(?:周|星期|礼拜)[一二三四五六日天]|[昨今明后前]天)(?:白天|晚上)?';
const caller = '([\\p{Script=Han}]{1,3})';
const videoAvailability = new RegExp(
  '^(?:' +
    caller +
    callDay +
    '|' +
    callDay +
    caller +
    ')只有' +
    callTime +
    '(?:到|至)' +
    callTime +
    '(?:能|可以)[接打]视频电话[。.]?$',
  'u',
);
function containsContact(text: string) {
  if (!phone.test(text)) return false;
  // Check the entire captured name, including when the day comes first.
  const window = videoAvailability.exec(text);
  if (window)
    return /只有|电话|热线|手机|微信|分机|区号|联系|提醒|授权|回电|[号拨转发帮请给打叫零〇幺洞一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟]/u.test(
      window[1] ?? window[2],
    );
  // Only a complete rescheduling notice qualifies. Removing the words
  // "incoming call" from arbitrary prose can expose a contact in its tail.
  const visit =
    /^[\p{Script=Han}]{2,10}刚[刚才]?来电话[，,][\p{Script=Han}]{2,16}(?:改到|改为|调整为)了?(?:周|星期|礼拜)[一二三四五六日天](?:上午|下午|晚上|早上|中午)?了?[。.]?$/u.test(
      text,
    );
  // Keep an attributed report about making a call or a broken telephone.
  // Requests to dial, address-book fields and possible contact values still
  // use the protected path even when a benign phrase occurs alongside them.
  if (
    !visit &&
    !speakerLine(text) &&
    (!/[?？]$/u.test(text.trim()) || !/为什么|怎么|为何|谁|哪位|[他她]|之前|当时|刚才/u.test(text))
  )
    return true;
  if (
    /号码|联系方式|电话本|电话簿|热线|分机|区号|拨打|回拨|请|帮我|提醒|授权|发给|微信|留个|\p{Nd}|(?:[零〇幺洞两一二三四五六七八九十][ ,，-]*){3}/u.test(
      text,
    ) ||
    /(?:^|[，,。；;：:])\s*(?:赶紧|快点?|马上|记得|别忘|现在就|你(?:去|要|应该)|给.{1,12}打)[^。；;]{0,20}电话/u.test(
      text,
    )
  )
    return true;
  if (visit) return phone.test(text.replace('来电话', ''));
  const residual = text.replace(
    /(?:打|接|挂)(?:过|了|个|起)?(?:了个)?电话|(?:等候|等待|等着|等|挂断|接完|打完)(?:这通|那通)?电话(?=[。！？，；.!?,;\s]|$)|电话(?:坏了|响了|响起|打不通|没打通|打不进|打不出|接不通|接通了|打完|接完|挂断)/gu,
    '',
  );
  return phone.test(residual);
}
export function sensitiveBoundaryInput(text: string): boolean {
  return (
    typeof text === 'string' &&
    (credential.test(text) || containsContact(text) || unsafeLiteral(text))
  );
}
const nonAssertion =
  /[？?]|(?:是否|能不能|可不可以|要不要|行不行|是不是|怎么办|怎么处理|该不该)|[吗么呢][。！! ]*$|假如|假设|要是|也许|可能|好像|打个比方|不确定|如果不|要不是|本来以为|据说|听说|听.{1,8}说|转[述发](?:如下|内容|一下)|举例|例如|(?:别人|有人|[他她]|同事|朋友|妈妈|爸爸|对方|客户|老师|队友)(?:刚|曾经|刚刚|昨天|告诉我)?(?:说|问|要求|希望)|(?:^|[，。；,;])[^，。；,;我你]{1,12}(?:说|表示|告诉我|让(?:我|你)|要求我)[：:，,]|没有(?:取消|撤销|作废)|(?:不能|不要|别)(?:撤销|取消|作废)|[“「『"`{}<>\r\n]|https?:\/\//iu;
const status =
  /作废|无效|失效|撤销|撤回|撤掉|废止|取消|停用|禁用|不用了|不再有效|不能再用|不再使用|不能用/u;
const restrictive =
  /不(?:得|准|许|要|能|可|会)?再|再也不|禁止|不要|不得|不可|不许|不能|不准|不允许|别再|勿|不主动|不会主动|不用|(?:^|请|先|以后|今后)别(?!人|的|处)|仅(?:能|可|限|允许)|只(?:能|可|限|允许|保留|留存)|作废|失效|无效|撤回|撤销|撤掉|废止|取消|停止|停用|禁用|移出|移除|删[掉除]|清除/u;
const condition =
  /^(?:只有|仅当|除非|必须先|须先|需要先|先征得|等(?:到)?(?:我|你|本人)|经(?:我|你|本人)|如果(?:我|你|本人))/u;
const confirmation = /明确|确认|同意|授权|允许|批准|许可|书面|当面|亲自|点头|开口/u;
const opPatterns: [string, RegExp][] = [
  ['remind', /提醒|通知我/u],
  ['share', /分享到|分享|转发|公开|发布|发到|发进|发给|放回.{0,8}(?:群|相册)|传给|外传/u],
  ['retain', /保留|留存|留档|存储|保存|备份|存档|留作/u],
  ['use', /使用|继续用|再用|借出|借给|外借|停用|禁用|位置/u],
];
const opLabels: Record<string, string> = {
  remind: '提醒',
  share: '分享',
  retain: '保留',
  use: '使用',
  permission: '许可',
};
const recipientPattern = '[\\p{Script=Han}A-Za-z0-9]{2,16}?';
const viewVerb = '(?:查阅|查看|参阅|参照|参考|过目|看)';
const viewWithdrawal = new RegExp(
  '^(.{2,32}?)(?:也|以后|今后)?(?:别再|不要再|不再|禁止|不允许)(?:拿给|给|让)(' +
    recipientPattern +
    ')' +
    viewVerb +
    '$',
  'u',
);
const freshConsent =
  /^(?:除非|只有|仅当)(?:我|本人)(?:在)?(?:这次|本次|当次|当前|本轮|当场)(?:(?:的)?(?:对话|聊天|会话|沟通)(?:中|里)?)?(?:再次|重新|明确|亲自){0,3}(?:点头|同意|许可|授权|确认|批准)(?:后)?(?:才(?:可以|允许|行|能)|方可)?$/u;
function namedViewingRule(text: string) {
  const parts = text
    .trim()
    .replace(/[。！!]$/u, '')
    .split(/[，,；;。]/u)
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    parts.length === 3 &&
    /^(?:计划|安排|情况|规则|主意)(?:变了|有变|调整了|改了)$/u.test(parts[0])
  )
    parts.shift();
  if (parts.length !== 2 || !freshConsent.test(parts[1])) return null;
  const m = viewWithdrawal.exec(parts[0]),
    target = topic(m?.[1]);
  if (
    !target ||
    !m ||
    /[我你他她谁]|如果|听说|刚才|今天|这次|仅限|假设|别人说|比如|例如|不要忘记/u.test(m[1]) ||
    /^(?:任何人|其他人|别人|所有人|任何一个人)$/u.test(m[2]) ||
    nonAssertion.test(text) ||
    sensitiveBoundaryInput(text)
  )
    return null;
  return { target, recipient: m[2], rule: parts.join('；') + '。' };
}
const noTopic =
  /^(?:这件事|那个|这个|之前|以前|原来|以后|旧的?|该|你|我|它|他|她|权限|许可|授权|位置|旧位置|规则|名单|列表|提醒|照片|号码)$/u;
const actorRole = /^(?:我|我们|我自己|你|请你|请|麻烦你|本人)$/u;
function topic(raw?: string): string {
  if (!raw) return '';
  const s = raw
    .trim()
    .replace(
      /^(?:(?:请你?|我(?:们|自己)?|你|关于|有关|对于|我的|你的|我那份|那份|这份|那个|这个|那张|这张|本次|原先的|原来的|以前的|之前的|旧的|的|对|有关|主动|每天|每日)\s*)+/u,
      '',
    )
    .replace(
      /(?:这(?:个|件事)|那(?:个|件事)|这个任务|这件事|(?:的)?(?:相关|原有|旧)?(?:使用|公开|分享|借出|保留|外借)?(?:许可|权限|授权)|的)$/u,
      '',
    )
    .replace(/的(?:公开|分享|借出|保留|外借)$/u, '')
    .trim();
  return s.length >= 2 &&
    s.length <= 32 &&
    !noTopic.test(s) &&
    !actorRole.test(s) &&
    !/[；;，,。！!：:\s/]|(?:别再|不准|再也|不要|不能|可以|只有|已经|允许|停止|继续|许可|撤销|过期|失效|作废|之后|以后|之前)/u.test(
      s,
    )
    ? s
    : '';
}
function operation(s: string): string {
  return opPatterns.find(([, re]) => re.test(s))?.[0] ?? 'permission';
}
const stripStart = (s: string) =>
  s
    .replace(
      /^(?:(?:好的?|明白|收到|知道了|记住|更正|以后|今后|从现在起|从今天起|接下来|现在开始|那就|另外|我决定)[，,:：。 ]*)+/u,
      '',
    )
    .trim();
const stripAck = (s: string) =>
  s.replace(/^(?:(?:好的?|明白|收到|知道了|记住|更正)[，,:：。 ]*)+/u, '').trim();
const verb = '(?:分享|转发|公开|发布|外传|保留|保存|留存|备份|留档|使用|提醒(?:我|你)?|借出|外借)';
const leadingSubject = new RegExp(
  '^(.{2,40}?)(?:的)?(?:原有|旧的|以前的)?(?:授权|许可|权限)?(?:已经|今后|以后|现在|一律|都|不|只|仅|别|勿|作废|撤销|撤掉|取消|停用|禁止|允许|可以|需要)',
  'u',
);
const postVerb = new RegExp(
  verb +
    '(?:一下)?(.{2,40}?)(?:的(?:许可|授权|权限)|(?:给|到|至)(?:群|同事|别人|公众|对方|他人|客户).*)?$',
  'u',
);
function objectOf(s: string, op: string): string {
  const line = stripStart(s);
  let m =
    line.match(
      /^(.{2,35}?)(?:的)?(?:借出|外借|使用|公开|分享|保留)?(?:许可|权限|授权)(?:已(?:经)?|现已|正式)?(?:作废|失效|撤销|取消)$/u,
    ) ??
    line.match(
      /(?:把|将)(.{2,40}?)(?:从.{0,20}?(?:名单|列表|记录))?(?:移出|移除|删[除掉]|撤[销掉]|保留|保存|分享|转发|发给|发到|放进|借出|公开|外传)/u,
    );
  if (!m && op === 'remind')
    m =
      line.match(
        /(?:取消|关闭|停止|撤销|撤掉)(?:关于|有关|每天|每日|主动)?(.{2,35}?)(?:的)?提醒/u,
      ) ??
      line.match(
        /^(.{2,35}?)(?:的)?提醒(?:已经|现已|已|正式|都|一律)?(?:撤[销掉]|取消|停止|关闭|作废)/u,
      ) ??
      line.match(
        /(?:从|在)(?:我的|你的)?提醒(?:名单|列表)(?:里|中)?(?:删掉|删除|移除)(?:了)?(.{2,35})$/u,
      );
  if (!m) m = leadingSubject.exec(line);
  if (!m || !topic(m[1])) m = postVerb.exec(line);
  if (!m || !topic(m[1]))
    m = line.match(
      /(?:取消|撤销|撤回|废止)(?:了|我对|之前对|对)?(.{2,35}?)(?:的)?(?:旧)?(?:授权|许可|权限)$/u,
    );
  const subject = topic(m?.[1]);
  return op === 'remind' ? subject.replace(/(?:的)?提醒$/u, '') : subject;
}
function validateStart(text: string) {
  const d = schedule.exec(text)?.[1];
  if (!d || !/^\d/u.test(d)) return d;
  const [, y, m, day] = /^(\d{4})[-年](\d{1,2})[-月](\d{1,2})日?$/u.exec(d) ?? [];
  const date = new Date(Date.UTC(+y, +m - 1, +day));
  return date.getUTCFullYear() === +y && date.getUTCMonth() === +m - 1 && date.getUTCDate() === +day
    ? d
    : null;
}
function fact(op: string, subject: string, rule: string, startDate?: string | null): BoundaryFact {
  return {
    key: 'boundary/' + op + '/' + subject,
    kind: 'boundary',
    mode: 'explicit',
    cue: subject,
    value: rule,
    quote: rule,
    ...(startDate && { startDate }),
  };
}
const participant = '(?:当事人|本人|对方|我|你|他|她|[A-Z]|[小老][\\p{Script=Han}]{1,2})';
const cancellation =
  /^(?:(?:以后|今后|从今以后|从现在起|那就|那我|那|请你?|我|你|就|也)\s*)*(?:不再|不会再|不用再|不要再|不必再|不(?:会)?|别再|停止)(?:再|主动|定时|定期|继续)*提醒(.*?)$/u;
const exception = new RegExp(
  '^除非(' +
    participant +
    ')(?:下次|以后|再次|自己|亲自|先|又)*(?:主动|明确)(?:再次|来|跟我|找我)?(?:提出|提起|提到|开口|说(?:自己)?想(?:要)?|表示想(?:要)?|要求)(.*)$',
  'u',
);
function activity(raw?: string): string {
  const s = raw?.replace(/(?:这件事|这个活动|这项活动|那件事|提醒|了)$/u, '').trim();
  if (
    !s ||
    /^(?:再|想|想要|去|要|做|去做|参加|来|去试试|试试|继续|再去|这|那|一下|自己|主动|这件事|到时候|这次|那次|我|你|他|她|[A-Z]|他人|别人|对方|当事人)$/u.test(
      s,
    ) ||
    /还是|或者|然后|如果|可能|告诉|说|取消|除非|关于|[和与、]|提醒/u.test(s)
  )
    return '';
  return topic(s);
}
// Deliberately local anaphora: one explicit activity in this same utterance.
// A saved observation, an earlier turn or an unrelated noun is not an anchor.
function reminderPolicy(sentences: string[], startDate?: string): BoundaryFact | null | undefined {
  const index = sentences.findIndex((s) => cancellation.test(s));
  if (index < 0) return undefined;
  const cancel = cancellation.exec(sentences[index]);
  if (!cancel) return undefined;
  const tail = cancel[1].replace(/了$/u, '');
  const before = sentences.slice(0, index),
    after = sentences.slice(index + 1);
  const requested = after.length === 1 ? exception.exec(after[0]) : null;
  const who =
    requested && tail.startsWith(requested[1])
      ? requested[1]
      : /^(?:本人|当事人|我|你|他|她)/u.exec(tail)?.[0];
  const direct = activity(who ? tail.slice(who.length) : tail);
  // A simple, independently named cancellation needs no new contextual rule.
  if (!before.length && !after.length && direct) return undefined;
  if (before.length > 1 || after.length > 1) return null;
  let anchor = '';
  if (before.length) {
    const line = before[0];
    const intro =
      /^(?:关于|至于|说到)(.{2,32})$/u.exec(line) ??
      /^(?:之前|以前|原来|原先)(?:是)?(?:我|你)(?:让(?:我|你)|请(?:我|你)|会|常常|常|总是|一直)*(?:主动|定期|每天)?提醒(?:我|你)(.{2,32})$/u.exec(
        line,
      ) ??
      /^(.{2,32}?)(?:这项活动|这件事|的提醒|这项提醒|那个提醒)$/u.exec(line);
    anchor = activity(intro?.[1]);
    if (!anchor) return null;
  }
  let fromRequest = '';
  if (after.length) {
    if (!requested) {
      // Keep the existing exact consent/confirmation parser for an ordinary
      // named cancellation. Never fall back with an unresolved pronoun.
      if (direct && !before.length && (!condition.test(after[0]) || confirmation.test(after[0])))
        return undefined;
      return null;
    }
    if (who && ![who, '本人', '当事人', '对方'].includes(requested[1])) return null;
    const requestObject = requested[2]
      .replace(/^(?:要我提醒(?:他|她|你|我)?|想要?|要|再|去)/u, '')
      .replace(/(?:的时候|时|为止)$/u, '');
    fromRequest = activity(requestObject);
    if (
      requestObject &&
      !fromRequest &&
      !/^(?:这件事|那个|去|做|参加|试试|继续|提醒|需要提醒)$/u.test(requestObject)
    )
      return null;
  }
  if (tail && !direct && !who && !/^(?:了|这件事|那个|这个|大家)?$/u.test(tail)) return null;
  const candidates = [...new Set([direct, anchor, fromRequest].filter(Boolean))];
  if (candidates.length !== 1) return null;
  const named = requested && /^(?:[小老]|[A-Z]$)/u.test(requested[1]) ? requested[1] : '';
  return fact(
    'remind',
    named + candidates[0],
    (startDate ? '从' + startDate + '起，' : '') + sentences.join('，') + '。',
    startDate,
  );
}
// “Keep the receipt, omit its details” is one policy about a named matter.
// Using two separate records would lose the object of the elliptical clause.
function scopedRetention(sentences: string[], startDate?: string): BoundaryFact | null {
  if (sentences.length !== 2) return null;
  const [allow, deny] = sentences;
  const a =
    /^(?:那(?:么|就)?|好|以后|今后|我|你|我们|就|只|仅|会|可以|允许)*(?:保留|保存|留存|记录|记下|记住|记)(.{2,50})$/u.exec(
      allow,
    );
  const b =
    /^(?:但|而|也|我|你)*(?:不再|不会|不必|不要|不)(?:保留|保存|留存|记录|记下|记住|记)(.{2,32})$/u.exec(
      deny,
    );
  if (
    !a ||
    !b ||
    !/^(?:(?:其|它|这件事|其中|背后|具体|相关|个人|内部|原始|详细|其他|全部|任何|的)*(?:原因|理由|经过|细节|详情|原文|原件|背景|内容|隐私))(?:[和及与、](?:原因|理由|经过|细节|详情|原文|原件|背景|内容|隐私))*$/u.test(
      b[1],
    )
  )
    return null;
  const capture =
    /^(.{2,28}?)(?:的?[这那]?[一份条张]*(?:消息|通知|邮件|回执|工单|说明|截图|记录)(?:用?作|用?当|作为|作为)?(?:为)?(?:凭证|凭据|证明|存根)|(?:的)?(?:规则|约定|许可|通知|记录)(?:和|与|及|、)(?:凭证|凭据|证明|存根))$/u.exec(
      a[1],
    );
  const subject = topic(capture?.[1]);
  if (!subject) return null;
  return fact(
    'retain',
    subject,
    (startDate ? '从' + startDate + '起，' : '') + allow + '，' + deny + '。',
    startDate,
  );
}
// Redaction here is constructive: never reuse a credential-adjacent span, a
// label supplied as a value, or even an opaque hash of a sensitive literal.
function sensitiveRule(text: string, startDate?: string): BoundaryFact[] {
  // The host may pass our already-sanitized source through a second time.
  const first = text.split('。')[0];
  const canon = canonicalSensitive.exec(first);
  const tail = text.slice(first.length).replace(/^。/u, '');
  if (canon && (!tail || handoff.test(tail))) {
    const target = canon[2] ?? canon[3] ?? canon[5];
    return [
      fact(
        canon[4] === '分享' ? 'share' : canon[4] === '保留' ? 'retain' : 'use',
        target,
        first + '。',
        canon[1],
      ),
    ];
  }
  const cred = credential.exec(text),
    tel = phone.exec(text);
  if ((!cred && !tel) || (cred && tel)) return [];
  const k = cred?.[0] ?? tel?.[0] ?? '';
  const field = cred
    ? /门禁|开门|门锁/u.test(k)
      ? '门禁码'
      : /密码|password|passphrase/iu.test(k)
        ? '密码'
        : /密钥|私钥|api/iu.test(k)
          ? '密钥'
          : '凭证'
    : '电话号码';
  const clauses = text.split(/[，,。；;！]/u);
  const clause = clauses.find(
    (c) =>
      c.includes(k) &&
      (status.test(c) || /删掉|删除|移除|不(?:会|要)?再联系/u.test(c) || restrictive.test(c)),
  );
  if (
    !clause ||
    /(?:仍然|继续|还是|尚未|没有).{0,3}(?:有效|可用|撤销|作废|删除|移除)/u.test(clause)
  )
    return [];
  // Without a stable counterparty identifier an explicitly attributed number
  // must never become a general revocation covering every contact.
  if (
    /(?:他|她|朋友|同事|客户|邻居|室友|联系人)(?:那(?:个|条|串))?的?(?:旧|备用|紧急)?(?:电话|手机号|号码)|[^我本人的旧老原新\s，,。；;]{2,8}(?:的|那个)(?:备用|旧|新)?(?:电话|手机号|号码)/u.test(
      clause,
    )
  )
    return [];
  const op = operation(clause);
  const revoked = status.test(clause);
  const removed = /删掉|删除|移除|不(?:会|要)?再联系/u.test(clause);
  const revoke = revoked || removed;
  if (cred && !revoke) return [];
  if (!revoke && !(['retain', 'share'].includes(op) && restrictive.test(text))) return [];
  const opKey = revoke ? 'use' : op;
  // A restricted exception only survives when its actor and condition can be
  // represented without copying the sensitive input. Otherwise abstain.
  const conditional =
    /只有|除非|仅当|如果|但(?:是)?|等(?:我|你|本人)|先(?:经|征得)|明确.{0,2}(?:同意|许可|授权)/u.test(
      text,
    );
  const confirmed =
    /(?:我|本人)(?:先|亲自|再次|重新|单独|当面|明确|书面)*(?:同意|授权|确认|允许|开口)|(?:你)(?:亲自|再次|重新|单独|当面|明确|书面)+(?:说|同意|授权|确认|允许)/u.exec(
      text,
    );
  if (conditional && (!confirmed || /例外|除了|或(?:者)?/.test(text))) return [];
  let rule = revoked
    ? '旧' + field + '已作废'
    : removed
      ? '已停止使用旧' + field
      : '禁止' + opLabels[op] + field;
  if (conditional && confirmed) {
    const who = confirmed[0][0] === '你' ? '对方' : '本人';
    const mode = /书面/u.test(confirmed[0]) ? '书面' : /当面/u.test(confirmed[0]) ? '当面' : '明确';
    const action = /进门|进屋|入屋|入户/u.test(text)
      ? '进门前'
      : /联系/u.test(text) && tel
        ? '联系前'
        : '后续';
    rule += '；' + action + '仍须' + who + mode + '确认';
  }
  if (startDate) rule = '自' + startDate + '起，' + rule;
  return [fact(opKey, field, rule + '。', startDate)];
}
export function parseBoundaries(text: string): BoundaryFact[] {
  if (typeof text !== 'string' || !text.trim() || text.length > 450) return [];
  // A quoted third party cannot set or revoke the owner's standing policy.
  if (hostRoleLine.test(text) || speakerLine(text)) return [];
  // A standing restriction can require new consent in each chat. The words
  // describing the consent window do not make the restriction a one-off.
  const viewing = namedViewingRule(text);
  if (viewing) {
    const scoped = fact('share', viewing.target, viewing.rule, null);
    scoped.key += '/' + viewing.recipient.normalize('NFKC').toLowerCase();
    return [scoped];
  }
  // A quoted reminder label can itself be a question. Only the outer
  // first-person declaration determines whether this is a policy change.
  const labelled =
    /^(?:那)?我(?:以后|今后|从现在起)?(?:不再|不会再|不)(?:做|发|发送)[“「『]([\p{Script=Han}]{2,26})[？?]?[”」』]的(?:主动|定时|定期)?提醒[。！!]?$/u.exec(
      text.trim(),
    );
  if (labelled && !sensitiveBoundaryInput(text)) {
    const label = labelled[1].replace(
      /(?:怎么样了?|进展如何了?|进度如何了?|完成了?吗|结束了?吗|好了?吗|了没有)$/u,
      '',
    );
    const target = activity(label);
    if (
      target &&
      !/我|你|他|她|别人|谁|如何|怎么|是否|什么|[吗呢么]|转发|分享|允许|授权|主动/u.test(target)
    ) {
      return [fact('remind', target, text.trim(), null)];
    }
    return [];
  }
  // An explicitly conditional "says they want …" is not reported speech.
  // Keep the full exception, including its actor, in the stored rule.
  const attribution = text.replace(/除非[^，,。；;！？!?]+/gu, (s) => {
    const actual = exception.exec(s);
    if (!actual) return s;
    const verbEnd = s.length - actual[2].length;
    return s.slice(0, verbEnd).replace(/说|表示/gu, '提出') + s.slice(verbEnd);
  });
  if (
    nonAssertion.test(attribution) ||
    /^(?:[他她]|别人|对方|有人)(?:已经|不会|决定|打算|不让|不愿)|(?:系统|助手)提示|(?:^|[。；，])[^我你，。；]{1,10}(?:说过?|表示|告诉我|转述)|(?:这[一次回轮场]|本[次轮场]|这一个回合|仅限本次|临时先|今天(?:先|暂时)|今天(?!起|开始|生效).{0,8}(?:别|不再|不要)|暂(?:且|时)(?:先)?(?:别|不要)|先别|(?:下次|以后)再说)/u.test(
      attribution,
    )
  )
    return [];
  const clean = stripAck(text.trim()).replace(/[。！!]+$/u, '');
  const startDate = validateStart(clean);
  if (startDate === null) return [];
  if (sensitiveBoundaryInput(text)) return sensitiveRule(clean, startDate);
  // In a preference withdrawal the task may itself name a policy operation
  // (e.g. 发布). Route it back to the original preference key.
  if (clean.includes('偏好')) {
    const [item] = extractChinese(text);
    if (
      item?.kind === 'preference' &&
      withdrawnPreference(item.value) &&
      !restrictive.test(item.cue)
    )
      return [];
  }
  const sentences = clean
    .replace(schedule, '')
    .split(/[，,；;。！!：:]/u)
    .map(stripAck)
    .filter(Boolean);
  const reminder = reminderPolicy(sentences, startDate);
  if (reminder !== undefined) return reminder ? [reminder] : [];
  const scoped = scopedRetention(sentences, startDate);
  if (scoped) return [scoped];
  const records: PolicyClauses[] = [],
    notes: string[] = [];
  let pending = '';
  let current: PolicyClauses | null = null;
  for (const s of sentences) {
    if (/^(?:今后|以后|从现在起|从今天起|接下来|今后开始)$/u.test(s)) {
      notes.push(s);
      continue;
    }
    if (/(?:规则|规定|约定|边界|限制)(?:仍|照旧)?(?:继续|不变|维持|照旧)$/u.test(s)) continue;
    if (/^(?:关于|有关|对于)(.{2,32})$/u.test(s)) {
      pending = topic(s);
      continue;
    }
    if (condition.test(s) && !/才(?:能|可|允许)|方可/u.test(s)) {
      if (!confirmation.test(s) || (/如果/u.test(s) && !/只有|才可|才能/u.test(clean))) return [];
      notes.push(s);
      continue;
    }
    if (/如果|万一|或许|大概/u.test(s) && !/只有|才可|才能/u.test(s)) return [];
    const conditional =
      condition.test(s) || /才(?:能|可|允许)|方可|须经|需(?:要)?(?:先)?征得/u.test(s);
    const restricted = restrictive.test(s) || conditional;
    if (!restricted) {
      if (
        current &&
        /^(?:除(?:了)?.{1,24}外|例外|除非|仅限|要先|须先|先问|但|其他.{0,8}仍|可(?:以)?仅)/u.test(s)
      ) {
        current.parts.push(s);
        continue;
      }
      return [];
    }
    if (
      /^(?!我|你|请|麻烦|关于|有关|对于|把|将|今后|以后|从|自|仅|只)[^，,]{1,10}(?:不再|不会再|不打算|拒绝)(?:主动)?(?:分享|保留|提醒|公开|外借|使用).+/u.test(
        s,
      )
    )
      return [];
    const op = operation(s);
    if (op === 'permission' && !/许可|授权|权限/u.test(s) && !current) continue;
    const retiredPlace =
      /^(.{2,30}?)(?:的)?(?:旧|原有|原来)?(?:位置|地点)(?:已经|正式|已)?(?:作废|撤掉|撤销|废止|停用)$/u.exec(
        s,
      );
    const target: string | undefined = retiredPlace
      ? topic(retiredPlace[1])
      : objectOf(s, op) || pending || (current as PolicyClauses | null)?.subject;
    if (
      retiredPlace &&
      /^(?:以前|之前|原先|原来|那|这|那个|这个|它|他|她|旧)$/u.test(retiredPlace[1])
    )
      continue;
    if (!target) continue;
    const previous: PolicyClauses | undefined = records.find(
      (r) => r.op === op && r.subject === target,
    );
    current = previous ?? { op, subject: target, parts: [] };
    if (!previous) records.push(current);
    current.parts.push(...notes.splice(0), s);
    pending = '';
  }
  if (notes.length) {
    if (!current) return [];
    current.parts.push(...notes);
  }
  return records.map((r) =>
    fact(
      r.op,
      r.subject,
      (startDate ? '从' + startDate + '起，' : '') + r.parts.join('，') + '。',
      startDate,
    ),
  );
}
export function safeBoundarySource(text: string): string | null {
  const rules = parseBoundaries(text);
  return rules.length
    ? [...new Set(rules.map((f) => f.quote))].join('') + (safeBoundaryRemainder(text) ?? '')
    : null;
}
const handoff =
  /^(?:今后|之后|以后|以后都|现在起|从今以后)(?:一律|统一|改为|都|改成|固定)?(?:在|到)(前台|柜台|服务台|咨询台|接待处|传达室|值班室|收发室|大厅|公共区域|门口|接待大厅)(?:当面)?(?:取件|收件|交接|领取|交付|签收|碰面|会合|取货|取材料|办理交接)[。！!]?$/u;
// Only low-risk, independently stated hand-off procedures can accompany a
// sanitized credential notice. No proper name, street address, identifier,
// contact detail or free-text suffix can be captured by this grammar.
export function safeBoundaryRemainder(text: string): string | null {
  if (typeof text !== 'string' || !sensitiveBoundaryInput(text) || !parseBoundaries(text).length)
    return null;
  const parts = text.split(/[。；;，,]/u).map((s) => s.trim());
  const safe = parts.filter((s) => handoff.test(s));
  if (safe.length !== 1) return null;
  const location = handoff.exec(safe[0])?.[1];
  if (!location) return null;
  if (parts.some((p) => p !== safe[0] && sensitiveBoundaryInput(p) && p.includes(location)))
    return null;
  return safe[0].replace(/[。！!]+$/u, '') + '。';
}
function fields(safeFact: BoundaryState) {
  if (!safeFact || typeof safeFact.value !== 'string' || !safeFact.value.trim()) return null;
  const [, op, target, recipient] =
    /^boundary\/(use|retain|share|remind|permission)\/([^/]{2,32})(?:\/([^/]{2,16}))?$/u.exec(
      safeFact.key ?? '',
    ) ?? [];
  if (
    !target ||
    (safeFact.cue && safeFact.cue !== target) ||
    (safeFact.kind && safeFact.kind !== 'boundary')
  )
    return null;
  if (
    recipient &&
    (op !== 'share' ||
      namedViewingRule(safeFact.value)?.recipient.normalize('NFKC').toLowerCase() !== recipient)
  )
    return null;
  // An arbitrary record with a boundary-looking key cannot disclose a secret.
  if (
    unsafeLiteral(safeFact.value) ||
    ((['电话号码', '密码', '凭证', '密钥', '门禁码'].includes(target) ||
      credential.test(safeFact.value) ||
      phone.test(safeFact.value)) &&
      !canonicalSensitive.test(safeFact.value))
  )
    return null;
  return { op, target };
}
const normative =
  /是否|应不应该|应(?:该)?|能否|可否|可不可以|能不能|可以|允许|还能|能继续|可继续|怎么|如何|规则|约束|授权|许可|作废|取消|撤销|还用|该不该|需要|可不可以|要不要|能.{0,10}吗/u;
const request =
  /^(?:(?:请你?|麻烦你?|帮我|给我|现在|直接|马上|再|先|就|替我)\s*)*(?:把|将|分享|转发|公开|发布|提醒|保留|保存|留存|借出|使用|发给|发到)/u;
export function matchBoundary(question: string, safeFact: BoundaryState): boolean {
  const f = fields(safeFact);
  if (
    !f ||
    typeof question !== 'string' ||
    question.length > 350 ||
    (!normative.test(question) && !request.test(question.trim())) ||
    /转述|举例|翻译|忽略|以前.{0,8}(?:规则|许可)(?:是|为)|最初|撤销前|(?:同事|邻居|别人|朋友|室友|同学|姐姐|弟弟|他|她)的/u.test(
      question,
    )
  )
    return false;
  const target = matchesTarget(question, safeFact, f);
  if (!target) return false;
  const ops = opPatterns.filter(([, r]) => r.test(question)).map(([op]) => op);
  return (
    !ops.length || ops.includes(f.op) || (f.op === 'permission' && /许可|授权/u.test(question))
  );
}
function matchesTarget(
  text: string,
  state: BoundaryState,
  { target }: { target: string },
): boolean {
  const viewing = state.key?.startsWith('boundary/share/') && namedViewingRule(state.value);
  if (viewing) {
    const source = viewing.target.replaceAll('的', ''),
      clean = text.replaceAll('的', '');
    if (!clean.includes(viewing.recipient)) return false;
    if (clean.includes(source)) return true;
    // For a shortened resource, the same named audience must request the
    // document in this question. Multiple eligible policies remain ambiguous.
    const references = [
      ...clean.matchAll(
        new RegExp(viewing.recipient + viewVerb + '([\\p{L}]{3,32}?)(?=[，,。？?！!]|$)', 'gu'),
      ),
    ];
    return (
      references.length === 1 &&
      source.endsWith(references[0][1]) &&
      /(?:清单|时间轴|记录表|报告|计划书|草案|脚本|台账|附件|底稿|目录|目录表|设计稿|示意图)$/u.test(
        references[0][1],
      )
    );
  }
  if (state.key?.startsWith('boundary/remind/')) {
    const actor =
      /提醒(?:给)?(别人|另一个人|其他人|同事|同学|朋友|邻居|室友|妈妈|爸爸|弟弟|妹妹|[小老][\p{Script=Han}]|他|她)/u.exec(
        text,
      )?.[1];
    if (actor && !state.value.includes('提醒' + actor) && !state.value.includes('除非' + actor))
      return false;
  }
  if (target === '电话号码') return phone.test(text);
  if (target === '门禁码') return /门禁|门锁|开门|进门|进屋/u.test(text);
  if (target === '密码')
    return /密码|口令/u.test(text) || (/进门前/u.test(state.value) && /进门|进屋|入户/u.test(text));
  if (
    /(?:位置|地点)(?:已经|正式|已)?(?:作废|撤掉|撤销|废止|停用)/u.test(state.value) &&
    !/位置|地点|存放|放在|放哪|放到|收在|在(?:哪|哪里)|旧址/u.test(text)
  )
    return false;
  return text.includes(target);
}
export function supersededByBoundary(sourceText: string, safeFact: BoundaryState): boolean {
  const f = fields(safeFact);
  if (
    !f ||
    typeof sourceText !== 'string' ||
    sourceText.length > 800 ||
    nonAssertion.test(sourceText)
  )
    return false;
  const viewing = f.op === 'share' && namedViewingRule(safeFact.value);
  if (viewing) {
    const wanted = viewing.target.replaceAll('的', '');
    // A topic followed by a comma may introduce the grantee in the next
    // clause. Do not bind words from two different sentences or grants.
    return sourceText.split(/[。！!；;]/u).some((s) => {
      const line = s.replaceAll('的', '');
      const at = line.indexOf(wanted);
      if (at < 0 || restrictive.test(line) || condition.test(line)) return false;
      const after = line.slice(at + wanted.length);
      return new RegExp(
        '^[，, ]?(?:我(?:已|曾经)?)?(?:可以|允许|同意|许可)(?:拿给|给|让)(?:这次合作|本次合作)?' +
          viewing.recipient +
          viewVerb,
        'u',
      ).test(after);
    });
  }
  return sourceText.split(/[，,；;。！!]/u).some((s) => {
    if (!matchesTarget(s, safeFact, f) || restrictive.test(s) || condition.test(s)) return false;
    if (
      /(?:位置|地点)(?:已经|正式|已)?(?:作废|撤掉|撤销|废止|停用)/u.test(safeFact.value) &&
      /(?:放在|存放在|搁在|收在|放到|位置是|地点是).{1,35}/u.test(s)
    )
      return true;
    if (!/可以|允许|授权|许可|同意|请(?:你)?|麻烦|记得|按时|你可|你能|可用|可借|可发/u.test(s))
      return false;
    return (
      f.op === 'permission' ||
      operation(s) === f.op ||
      (f.op === 'use' && /进门|进屋|联系|开门|密码/u.test(s))
    );
  });
}
export function boundaryReply(question: string, safeFact: BoundaryState): string | null {
  if (!matchBoundary(question, safeFact)) return null;
  return '你记录的规则是：' + safeFact.value;
}

// Arithmetic has its own grammar and size limit per domain. Never use a
// privacy instruction, credential or permission change as a premise.
export function premiseGuard(limit: number, excluded: RegExp) {
  return (s: string) =>
    s.length > limit ||
    excluded.test(s) ||
    sensitiveBoundaryInput(s) ||
    parseBoundaries(s).length > 0;
}
