// Only consume participant labels actually present in the exchange. The
// remaining grammatical question must stand on its own: a topic, third
// person's name or new location is an argument and cannot be discarded.
const dimensions = [
  [
    'relation',
    /^(?:关系|什么关系|怎么称呼|什么身份关系)$/u,
    '双方的称呼和交谈方式，彼此的身份关系',
  ],
  [
    'occupation',
    /^(?:职业|身份|做什么工作|从事什么工作|干什么工作|什么职业|什么工作|什么身份)$/u,
    '我工作的职责、服务对象、专业活动',
  ],
  [
    'place',
    /^(?:哪[里儿]|什么地方|什么地点|哪[里儿](?:工作|交谈|说话))$/u,
    '眼前的场所、正在办理的事情、周围的环境',
  ],
  ['activity', /^(?:做什么|干什么|忙什么|干吗|忙些?什么)$/u, '我正在做的具体活动，刚刚在忙的事'],
  ['search', /^(?:找什么|寻找什么)$/u, '正在寻找、丢失、找不到哪件东西'],
  ['condition', /^(?:怎么了|怎么回事|什么情况|发生什么事)$/u, '发生的问题，眼下的处境或身体感受'],
  [
    'attitude',
    /^(?:(?:对自己)?感觉怎么样|什么态度|有什么看法|什么意思|什么心情|心情怎么样)$/u,
    '说话人的评价、感受和态度',
  ],
  [
    'overview',
    /^(?:正确|符合情况|知道什么|得知什么|推断什么|谈论什么|说什么|什么情况)$/u,
    '交谈的主要内容，交代的具体事实',
  ],
] as const;

function participantLabel(value: string) {
  return /^(?:这位|那位)?([男女])(?:的|方|士|生|性)$/u.exec(value)?.[1] ?? value;
}

// A bounded, personally attributed request for an upcoming action. A named
// third party, a completed action or a suggestion by the other participant
// cannot establish the target speaker's expressed intention.
export function intendedSpeaker(query: string) {
  const raw =
    /^(?:请问[，,]?)?([\p{Script=Han}·]{1,8}?)(?:接下来|下一步|现在)?(?:打算|准备|计划)(?:去)?(?:做|干|忙)(?:什么|啥)(?:呢)?[？?。]?$/u.exec(
      query.trim(),
    )?.[1];
  // A joint decision is not an individual speaker's declared intention.
  if (raw && /^(?:(?:这|那)?(?:两|二)(?:个|位)?(?:人|说话人)|双方|大家|[他她]们|我们)$/u.test(raw))
    return;
  return raw;
}

export function matchingParticipant(role: string, speakers: string[]) {
  if (speakers.includes(role)) return role;
  const aliases = speakers.filter((name) => participantLabel(name) === participantLabel(role));
  return aliases.length === 1 ? aliases[0] : undefined;
}

// Anonymous transcript labels can be bound to a name only via an immediate
// direct address and a first-person response. A mention of a colleague, a
// different labelled person, or a question addressed to a group is not an alias.
export function addressedParticipant(target: string, prompt: string, replyLabel: string) {
  if (!/^(?:男|女)(?:士|方|生|性)?$/u.test(replyLabel) || !/^[\p{Script=Han}·]{2,4}$/u.test(target))
    return false;
  const addressed = /^([\p{Script=Han}·]{2,4})[，,？?！!]\s*[你您](?!们).+[？?]$/u.exec(prompt);
  return addressed?.[1] === target;
}

/** A reference to the words themselves has an explicit speaker or an
 * explicit demonstrative. Do not strip any topic or a third person's name. */
export function speechInterpretation(query: string, speakers: string[]) {
  const q = query
    .trim()
    .replace(/^(?:请问|请解释一下)[，,]?\s*/u, '')
    .replace(/[？?。]$/u, '');
  if (
    /^(?:从)?(?:刚才(?:的)?|这|那)(?:一?段|个)?(?:对话|交谈|谈话)(?:中|里)?[，,]?(?:主要)?(?:告诉(?:了)?我们什么|(?:我们)?(?:可以|能)?(?:知道|看出|得知|了解到)什么|在(?:讲|聊|讨论|说)什么)(?:呢)?$/u.test(
      q,
    )
  )
    return { kind: 'exchange' } as const;
  if (
    /^(?:刚才(?:的)?|这|那)(?:一?句)(?:话)?(?:告诉(?:了)?我们什么|说明(?:了)?什么|想表达什么|是什么意思)(?:呢)?$/u.test(
      q,
    )
  )
    return { kind: 'last' } as const;
  const named =
    /^([\p{Script=Han}·]{1,8}?)(?:刚才|刚刚)?(?:想(?:表达|说明|强调)(?:的)?(?:是什么|什么意思|什么)|(?:说的)?这句话是什么意思|(?:说这话|说这句话)(?:时)?是?什么态度|是?什么态度|的态度(?:是什么|如何))$/u.exec(
      q,
    );
  if (named && !/^(?:说话人|两人|双方|大家|[他她]们|我|你|[他她])的?$/u.test(named[1])) {
    const speaker = matchingParticipant(named[1], speakers);
    return speaker ? ({ kind: 'speaker', speaker } as const) : ({ kind: 'unknown' } as const);
  }
}

export function statesIntention(body: string) {
  // Chinese can omit the repeated subject in "我刚交完班，打算去……".
  // Limit this to a first-person completed action and its immediate
  // continuation, without borrowing an intention from reported speech.
  const continuation =
    /^我(?:刚刚?|已经|上个?月|昨天|前天|今早|今天早上|此前)([^，,。；;！？?!]{1,20}(?:了|完))[，,]\s*((?:打算|准备|计划|决定).+)$/u.exec(
      body,
    );
  const action =
    continuation &&
    !/[他她你您谁]|[问说称听]|告诉|据说|朋友|同事|老板|经理|大家|对方/u.test(continuation[1])
      ? '我' + continuation[2]
      : body;
  const clauses = action.split(/[，,。；;！!]/u).filter(Boolean);
  if (/^(?:好|好的|好吧)$/u.test(clauses[0] ?? '')) clauses.shift();
  const [commitment, ...tails] = clauses;
  if (!commitment || tails.some((t) => !/^(?:再|然后|接着|并|让|以便)/u.test(t))) return false;
  if (/已经|过了|过[。！!，,]|改主意|后来|到时候再说|还不确定|也可能/u.test(action)) return false;
  if (/[？?]|原本|本来|之前|以前|曾经|不确定|没决定|没想好|万一|打算过|计划过|准备好了/u.test(body))
    return false;
  return /^(?:好[的吧]?[，,。]\s*)?我(?:们)?(?:准备(?:去|先|亲自)|(?:打算|决定|这就)(?!过|好了)|计划(?:去|先|亲自)|来(?:负责|处理|联系|检查|安排|办|打|问))[^。！？?]{1,90}/u.test(
    action,
  );
}

export function locatesAction(body: string, action: string) {
  return (
    (/[到从在往向朝]|经过|[路门站]口/u.test(body) && body.includes(action)) ||
    (action.endsWith('弯') &&
      ['左', '右'].some((direction) => body.includes(direction + action[0])))
  );
}

export function dialoguePerspective(query: string, speakers: string[], bodies: string[] = []) {
  query = query.replace(
    /(^|[，,：:]|关于)((?:这位|那位)?[男女](?:方|士|生|性))/gu,
    (match, lead: string, role: string) =>
      speakers.includes(participantLabel(role)) ? lead + participantLabel(role) : match,
  );
  const names = [...speakers]
    .sort((a, b) => b.length - a.length)
    .filter((name) => query.includes(name));
  const subject = names.length === 1 ? names[0] : undefined;
  const discourse = /(?:[二两]人|[二两]位|双方|[他她]们|说话人|对话|谈话|交谈)/u;
  if (!names.length && !discourse.test(query)) return;
  const withoutNames = names.reduce((part, name) => part.replaceAll(name, ''), query);
  const predicate = (
    names.length === 2 ? withoutNames.replace(/^[的\s]*[和与跟]/u, '') : withoutNames
  )
    .replace(
      /(?:两|这两|那两)个人|(?:这|那)?[二两](?:人|位)|双方|[他她]们|说话人|(?:我们)?(?:根据|通过|从)?(?:这|那)?段?(?:对话|谈话|交谈)(?:里|中)?/gu,
      '',
    )
    .replace(
      /(?:根据|通过|关于|其中|之间|的话|所说|下[面列]|哪一?项|最有可能|有可能|最可能|大概|也许|可能|应该|需要|到底|究竟|当时|刚才|刚刚|现在|正在|目前|我们|可以|能够|大致|最|是|在|的)|[\s,，、:：?？。]/gu,
      '',
    );
  for (const [kind, pattern, expansion] of dimensions) {
    if (pattern.test(predicate)) return { kind, expansion, subject };
  }
  // The place is unknown, but the requested action is specified. Preserve
  // it literally, including directional complements such as 转弯 / 向右转.
  const action = /^(?:哪[里儿]|什么地方)([\p{Script=Han}]{1,4})$/u.exec(predicate)?.[1];
  if (action && bodies.some((body) => locatesAction(body, action)))
    return { kind: 'place' as const, expansion: action + '的位置和地点', subject, action };
}

/** A named place or a pair of named people explicitly selected by the user
 * cannot be supplied by a conversation about a different venue or pair. */
export function missingDialogueReferent(query: string, speakers: string[], bodies: string[]) {
  const text = query.replace(/^(?:请问|刚才|刚刚|当时|现在|目前|关于|上次|那次谈到的)/u, '');
  const people =
    /^([\p{Script=Han}·]{2,5})[和与跟]([\p{Script=Han}·]{2,5}?)(?:之间|可能|是|有|什么关系)/u.exec(
      text,
    );
  const known = (name: string) =>
    speakers.includes(name) || speakers.includes(participantLabel(name));
  if (people && !people.slice(1).every(known)) return true;
  const subject =
    /^([\p{Script=Han}·]{2,4}?)(?=刚才|刚刚|当时|现在|正在|在(?:做|忙|干|找|哪[里儿])|是什么意思|怎么了)/u.exec(
      text,
    )?.[1];
  // A discourse adverb belongs to the speech predicate, after the named
  // participant. It does not extend a known name into an unknown speaker.
  const actor = subject?.replace(/(?:主要|大致|大概|究竟|到底|其实)$/u, '') ?? '';
  if (
    subject &&
    !/^(?:两人|二人|双方|他们|她们|说话人)$/u.test(subject) &&
    !known(subject) &&
    !known(actor) &&
    !bodies.some((b) => b.includes(subject)) &&
    dialoguePerspective(text, [subject])
  )
    return true;
  const place =
    /^([\p{Script=Han}]{2,10}(?:馆|站|厂|园|场|院|中心|基地|工作室))(?=的|这|那|上|下|今|明|昨|何|哪|几|什|通常|一般)/u.exec(
      text,
    )?.[1];
  return Boolean(place && !bodies.some((body) => body.includes(place)));
}
