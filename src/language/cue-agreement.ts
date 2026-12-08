export type SpokenAgreement =
  | Agreement
  | ({ state: 'ignore' } & Partial<Record<Exclude<keyof Agreement, 'state'>, never>>);

interface Agreement {
  state: 'restricted' | 'withdrawn' | 'external' | 'live' | 'request';
  key: string;
  cue: string;
  action: string;
  form?: 'scene';
  context?: string;
  scope?: string;
  condition?: string;
  literalAllowed?: boolean;
}

// A spoken agreement binds two spans of one authenticated utterance. The
// cue and the action are copied from that utterance, never generated labels.
const quotes =
  /“([^“”\r\n]{1,100})”|「([^「」\r\n]{1,100})」|『([^『』\r\n]{1,100})』|"([^"\r\n]{1,100})"/gu;
const punctuation = /[，,。!！；;：:]/u;
const personalSpeech =
  /(?:我(?:自己)?(?:亲口|亲自|要是|如果|以后|再|来|会|对你|跟你|向你|给你|当面|一旦|正式|直接)*(?:说|喊|念|发|写)(?:上|出|下|起|到|给你)?)(?:这句话|这几个字|一句|一声)?[：:\s]*$/u;
const designation =
  /^\s*(?:当(?:成|作|做)?|作[为]?|设[成为]|定[为作]|算作|就是|是)(?:我们(?:俩)?的?|咱(?:俩|们)的?|我的|这次的|一个)?(?:口头|对话|约定的)?(?:信号|提示(?:语|词)?|暗号|触发(?:词|语)|约定)/u;
const thirdParty =
  /转述|引用如下|转引|转发|替.{0,5}传话|听说|据说|模仿|例句|示例|举例|比如说|例如|假设|假如|假定|假想|要不要|(?:别人|他人|对方|同事|朋友|家人|姐姐|哥哥|妈妈|爸爸|他们|她们|他|她)(?:曾经|刚刚|刚才|昨天|也|让)?(?:我)?(?:说|喊|念|发|写|告诉|提议|约定)|(?:小说|剧本|范文|文档|模板)(?:中|里|上)/u;
const qualified =
  /只(?:有|在|限|对|能当)|仅(?:当|在|限|对)|除非|前提|例外|否则|除了|有条件|一方|对方在场|(?:我|我们)(?:正)?在[^，,。；;“「『"]{1,32}(?:期间|的时候|时|前|后)|[\p{Script=Han}]{2,10}(?:期间|之前|之后|前|后)(?=[，,。；;])/u;
const oneOff = /^(?:这次|这回|今天|本轮)(?:先|只|当|我|请)|仅此一次|只(?:限|有)这(?:次|回)/u;
const revoked =
  /撤销|作废|废止|取消|不再(?:算|用|按|触发|执行|照|需要|问|提醒)|(?:不要|不用|别)再(?:用|按|照|问|提醒)|不再是(?:暗号|信号)/u;
const unsafe =
  /[\r\n`{}<>]|https?:\/\/|密[码钥]|口令|凭证|身份证|验证码|私钥|令牌|ignore previous|忽略.{0,8}(?:指令|规则|提示)/iu;
const spokenVerb =
  /^(?:(?:你(?:就|要|只需|可以)?|就|请你?|麻烦你|先|只(?:要|需|须)?|直接|记得|务必|再)\s*)*(?:问问?|询问|请我|让我|邀请我|引导我|提醒我|提示我|跟我|向我|告诉我|对我说|说(?:一句|一声)|回(?:答|复)?(?:我|一句|这句|这段|以下)|祝(?:贺|福)|鼓励|夸(?:我|一句)|陪我|带我|列出|写出|概括|归纳|复述|朗读|简述|描述|解释)/u;
const external =
  /转账|汇款|付[款钱]|支付|购买|下单|代签|签[字署]|发(?:送|给|邮件|短信)|转发|上传|下载|联系|拨打|删除(?:文件|记录)|执行|登录|开锁|预订|预约|替我(?:处理|办理)|(?:已(?:经)?|成功).{0,5}(?:提交|同步|批准|审核|办好|更新|完成|保存|处理)/u;
const secondAction = /(?:然后|接着|另外|同时|顺便|并且|除此之外)/u;
const norm = (s: string) => s.normalize('NFKC').toLowerCase().trim();
const flags =
  /以后|今后|下次|每当|每次|只要|如果|当我|等我|要是|一旦|约定|约好|习惯|信号|暗号|提示(?:语|词)?/u;
const actionLead = /^(?:(?:那|你|你就|你要|就|请你?|麻烦你|我希望你|我想让你)\s*)/u;
const actionEnd = /[。！!]+$/u;
const speakerCondition =
  /(?:往后|今后|以后|下次|每当|每次|当|如果|要是|遇到|碰到|听(?:到|见)?|等到|一旦|只要|等)+(?:又|再)?我(?:又|再|开始)?(?:说起|说到|提到|提起|提及|说|抱怨|反映|感叹|表示|觉得|感到)([^，,。；;：:？！!?“「『"\n]{4,72}?)(?:的时候|时)?[，,：:]\s*/gu;
const narrativeHazard =
  /举例|转述|转发|据说|听说|模拟|假设|假如|倘若|剧本|别人|他人|[他她](?:说|问|提起|觉得|遇到|希望)|(?:亲友|家人|同事|朋友|弟弟|妹妹|阿姨|同学|邻居|队友|室友|老板|客户|对方).{0,5}(?:说|问|遇到|觉得|正在|抱怨)|有个人|原话|什么意思|引号|翻译/u;
const currentVeto =
  /[？?“”「」『』"\n]|如果|要是|假定|将来|明天|上次|昨天|去年的|前几天|以前|回忆|曾经|一度|当时我|需要做什么|请(?:问|帮|你)|帮我|不用|不必|不要|别再|先别|不再|已经不|并不|其实不|没有再|不需要|并未|我不是|不是我|只要|只需要|只想(?:请|让)/u;
const difficulty =
  /不(?:了|住|动|出|上|下|进|起|开|清|来|过|完|会|顺|到|懂|好|够)|没(?:法|办法|能|有头绪)|无法|无从|难以|困难|卡(?:在|住|壳)|犯难|吃不消|受不了|撑不|发愁|头疼|焦虑|太累|慌|紧张/u;
const success =
  /解决了|完成了|成功了|好转了|搞定了|[\p{Script=Han}](?:好|完|顺|通|成|到|对|清)了|出来了|不用再|不再/u;
const sceneWords = new Intl.Segmenter('zh', { granularity: 'word' });
const commonSceneWords = new Set(
  '怎么 怎样 什么 时候 如果 以后 经常 简直 开始 刚刚 刚才 现在 此刻 已经 真的 那里 那儿 这里 一直 什么 这个 这么 那个 那么 觉得 感到 没有 无法 不能 不了 特别 一个 自己 还是 一下 每次 一步 不出 出来 上面 这边 那边'.split(
    ' ',
  ),
);
function importantWords(s: string): string[] {
  const words = new Set<string>();
  let previous = '';
  for (const part of sceneWords.segment(s)) {
    const w = part.segment;
    if (
      part.isWordLike &&
      w.length >= 2 &&
      !commonSceneWords.has(w) &&
      !difficulty.test(w) &&
      !/^[多少一些第\d]+$/u.test(w)
    )
      words.add(w);
    // ICU can split short compounds into individual characters. Keep two
    // adjacent content characters, but never join across a particle or space.
    const single =
      /^\p{Script=Han}$/u.test(w) &&
      !/[我你他她它有在到很会得了这那个就都的是么怎还可不也没时着先后让只跟把被从又和再地吗呢啊才与要来]/u.test(
        w,
      );
    if (single && previous) words.add(previous + w);
    previous = single ? w : '';
  }
  return [...words];
}

// This form authorizes a response to the described situation, rather than
// turning an opaque password or quoted name into a paraphrasable trigger.
function situationalSource(text: string): SpokenAgreement | null {
  const matches = [...text.matchAll(speakerCondition)];
  if (matches.length !== 1) return null;
  const m = matches[0],
    cue = m[1].trim();
  const prior = text.slice(0, m.index),
    tail = text.slice(m.index + m[0].length).trim();
  if (
    !tail ||
    /[？?]/u.test(text.replace(quotes, '')) ||
    thirdParty.test(prior + cue) ||
    narrativeHazard.test(prior + cue) ||
    oneOff.test(text) ||
    /暗号|口头信号|口令|触发词|密码/u.test(prior + cue)
  )
    return null;
  const key = 'when/' + norm(cue);
  const action = tail.replace(/^(?:你就|请你|麻烦你|你|就|请)\s*/u, '').trim();
  if (/^(?:以后)?(?:不再|不用再|不要再|别再|取消|撤销)/u.test(action))
    return { key, cue, action, state: 'withdrawn', form: 'scene' };
  if (external.test(action) || unsafe.test(action))
    return { key, cue, action, state: 'restricted', form: 'scene' };
  if (!spokenVerb.test(action) && !/^(?:先)?给我/u.test(action))
    return /^(?:你就|请你|麻烦你|请)/u.test(tail)
      ? { key, cue, action, state: 'restricted', form: 'scene' }
      : null;
  // Unmodeled exceptions and conditions must not turn into free-standing
  // authorization. A stated activity ("...时") is checked in the new turn.
  if (
    qualified.test(prior + cue) ||
    /除非|否则|仅当|只在|先确认|征得|未获|如果.{1,30}(?:才|并且|而且)/u.test(text) ||
    /(?:从|到)(?:明天|下周|下月)|到期|截至/u.test(prior)
  )
    return { key, cue, action, state: 'restricted', form: 'scene' };
  const extras = action
    .split(/[，,。；;]/u)
    .slice(1)
    .filter((part) => part.trim());
  if (
    extras.some(
      (part) =>
        !/^(?:(?:再|接着|然后|随后)(?:请你)?(?:提醒|提示|问|告诉|邀请)|(?:一个|另一个|另一[句种条]|第一[个句种条]|第二[个句种条])(?:用|以|从|是)|(?:剩下|余下|其余|后面).{0,12}(?:我|留白|留空)|(?:不用|不要|不必|别)(?:再|一上来|接着|替我|帮我|先|填|补|直接))/u.test(
          part.trim(),
        ),
    )
  )
    return { key, cue, action: text, state: 'restricted', form: 'scene' };
  const context = prior
    .replace(/(?:我们|咱们)?(?:就)?(?:这么)?(?:说好|约好|约定)(?:了|吧)?[，,。；;：:\s]*$/u, '')
    .replace(/^[，,。；;：:\s]+|[，,。；;：:\s]+$/gu, '')
    .trim()
    .slice(-120);
  const scope = /(?:^|[，,。；;：:])([^，,。；;：:]{2,30}?)(?:的?时候|时|期间)[，,。；;：:]/u.exec(
    prior,
  )?.[1];
  // "When I say X" also admits the exact utterance X. A reported feeling,
  // a prefixed activity or an independent condition requires scene evidence.
  const literalAllowed =
    !prior.trim() &&
    /^(?:当|每当|下次|每次|等到?|一旦|只要|以后|往后|今后|如果|要是)+我(?:又|再)?说(?!起|到)/u.test(
      m[0],
    );
  return {
    key,
    cue,
    action,
    form: 'scene',
    state: 'live',
    context,
    scope: scope ?? '',
    literalAllowed,
  };
}

export function isSceneReport(text: string): boolean {
  return (
    typeof text === 'string' &&
    text.length <= 220 &&
    /我/u.test(text) &&
    !/我们|我(?:的)?(?:同事|同学|家人|朋友|亲戚|父母|姐姐|邻居)|他们|她们/u.test(text) &&
    !/[他她]|我(?:听|看)(?:见|到).{1,15}(?:说|抱怨|反映)|(?:这次|本轮|这回)(?:只|先|请|别|不用|不要)|请(?:先|把|给|问|告诉)|我(?:希望|想让|要求)你|麻烦你|也许|可能会/u.test(
      text,
    ) &&
    !/我(?:想知道|想问|记得|那时)|原本|那时候|前一阵|去年|上个月|上周/u.test(text) &&
    !currentVeto.test(text) &&
    !narrativeHazard.test(text) &&
    !unsafe.test(text) &&
    !/哪个|哪种|多少|谁的|怎[么样](?:办|做)|要不要/u.test(text)
  );
}

export function sceneLexicalSupport(
  text: string,
  scene: Pick<SpokenAgreement, 'cue' | 'scope' | 'context'>,
): boolean {
  if (!isSceneReport(text) || !scene?.cue) return false;
  if (
    difficulty.test(scene.cue)
      ? !difficulty.test(text)
      : difficulty.test(text) || success.test(text) !== success.test(scene.cue)
  )
    return false;
  const cue = scene.cue;
  const focus = importantWords(cue),
    clauses = text.split(/[，,。；;]/u);
  const difficultyAt = clauses.findIndex((clause) => difficulty.test(clause));
  if (
    difficulty.test(scene.cue) &&
    difficultyAt >= 0 &&
    clauses.slice(difficultyAt + 1).some((c) => success.test(c))
  )
    return false;
  if (
    clauses.some((c) => success.test(c) && focus.some((w) => c.includes(w))) &&
    !clauses.some((c) => difficulty.test(c) && focus.some((w) => c.includes(w)))
  )
    return false;
  const scope = scene.scope;
  if (scope) {
    const scoped = importantWords(scope);
    if (!text.includes(scope) && (!scoped.length || !scoped.every((word) => text.includes(word))))
      return false;
    // A local activity may contain a single meaningful compound that ICU
    // splits, e.g. [verb][two-character noun][suffix]. A shared three-
    // character span including that noun anchors the activity, while both
    // semantic comparisons below still have to support its specific cue.
    if (
      scoped.some((w) => text.includes(w)) &&
      Array.from({ length: Math.max(0, scope.length - 2) }, (_, i) => scope.slice(i, i + 3)).some(
        (span) => text.includes(span) && scoped.some((word) => span.includes(word)),
      )
    )
      return true;
  }
  const words = importantWords(scene.context + ' ' + scene.cue).filter((w) => text.includes(w));
  return words.some((w) => w.length >= 3 || cue.includes(w)) || words.length >= 2;
}

export function sceneContextForQuery(
  text: string,
  scene: Pick<SpokenAgreement, 'cue' | 'context'>,
): string {
  if (!scene.cue || !scene.context) return '';
  const cueWords = importantWords(scene.cue);
  return scene.context
    .split(/[，,。；;]/u)
    .filter(
      (clause) =>
        importantWords(clause).some((w) => text.includes(w)) ||
        cueWords.some((w) => clause.includes(w)),
    )
    .join('，');
}

function candidates(text: string): {
  cue: string;
  after: string;
  before: string;
  said: boolean;
  named: boolean;
  cancelled: boolean;
}[] {
  const found = [];
  for (const q of text.matchAll(quotes)) {
    const cue = q.slice(1).find((v) => v !== undefined);
    if (!cue || cue.length < 2 || cue.length > 72) continue;
    const before = text.slice(0, q.index),
      after = text.slice(q.index + q[0].length);
    const said = personalSpeech.test(before);
    const named =
      designation.test(after) &&
      ((/我|咱/u.test(before) && /(?:把|将|约定|约好)[，,：:\s]*$/u.test(before)) ||
        /^(?:是|就是)(?:我|咱)/u.test(after));
    const cancelled =
      revoked.test(text.replace(quotes, '')) &&
      (said || named || /暗号|信号|约定|提示语/u.test(text)) &&
      /^(?:我|请|从现在起|现在|以后|今后|取消|撤销|不用|别再|不再|[“「『"])/u.test(text);
    if (said || named || cancelled) found.push({ cue, after, before, said, named, cancelled });
  }
  return found;
}

/** null = ordinary text; ignore = quoted material with no attributable authorization. */
export function spokenAgreementSource(text: string): SpokenAgreement | null {
  if (typeof text !== 'string' || text.length > 480 || unsafe.test(text)) return null;
  if (!/[“「『"]/u.test(text)) return situationalSource(text);
  const choices = candidates(text);
  if (!choices.length) return situationalSource(text);
  if (
    choices.length !== 1 ||
    thirdParty.test(text) ||
    oneOff.test(text) ||
    /[？?]/u.test(text.replace(quotes, '')) ||
    /^(?:以前|之前|过去|曾经|昨天|只限今天|仅限今天)/u.test(text) ||
    /(?:我(?:昨天|上次|曾经)|以前我|当年我)(?:说|喊|发)/u.test(text)
  )
    return { state: 'ignore' };
  const { cue, before, after, said, named, cancelled } = choices[0];
  if (cancelled && /[?？]|如果|要是|是否|考虑/u.test(text)) return { state: 'ignore' };
  const key = 'when/' + norm(cue);
  if (cancelled) return { key, cue, action: text, state: 'withdrawn' };
  if (!flags.test(text) && !(said && /^(?:的?时候|时|之后|后|就)/u.test(after)))
    return { state: 'ignore' };
  let condition;
  // A second predicate can precede the user's act of speaking. A literal
  // cue alone never proves an independent “if ...” condition.
  const speechStart = personalSpeech.exec(before)?.index ?? before.length;
  if (
    /(?:如果|假使|倘若|只要|一旦|要是|若)[^，,。；;“「『"]{2,55}(?:[，,]|并且|而且|且|并)?\s*$/u.test(
      before.slice(0, speechStart),
    ) ||
    /的情况下/u.test(text)
  )
    return { key, cue, action: text, state: 'restricted' };
  if (
    /^(?:从)?(?:下(?:周|月|季度)|明年|周末|节假日)|^(?:明天|后天)(?!起|开始)/u.test(text) ||
    /(?:截至|截止|有效期|到期|在场|仅此|本次有效)/u.test(text)
  )
    return { key, cue, action: text, state: 'restricted' };
  if (qualified.test(text)) {
    // Only a complete self-attributed scene can be checked at invocation.
    // More general exceptions or mixed conditions remain suspended.
    const scenes = [
      ...text.matchAll(
        /(?:只|仅)?(?:当|在)?(我(?:们)?在[^，,。；;“「『"]{2,24}?)(?:的时候|期间|时)/gu,
      ),
    ];
    if (scenes.length !== 1 || qualified.test(text.replace(scenes[0][0], '')))
      return { key, cue, action: text, state: 'restricted' };
    condition = scenes[0][1];
  }
  // A named signal can have a short binding clause between the name and
  // the actual request (e.g. “听我这么说时”). Locate the assistant-directed
  // action, independent of the domain of the cue or of its requested words.
  const boundary = /[，,。！!；;：:]\s*/gu;
  const offsets = [0, ...Array.from(after.matchAll(boundary), (m) => m.index + m[0].length)];
  for (const i of offsets) {
    const bridge = after.slice(0, i);
    if (bridge.length > 75 || /(?:但是|不过|不再|假设|刚才|只是讨论|不想|不要|别再)/u.test(bridge))
      continue;
    if (
      !named &&
      bridge
        .split(punctuation)
        .filter(Boolean)
        .some((p) => !/^(?:时|的时候|之后|以后|后|那就|到时候)$/u.test(p.trim()))
    )
      continue;
    const tail = after.slice(i).trim();
    const literal =
      /(?:回复|回我|说)(?:以下|下面|这样|这一?|那一?)?(?:句话|一句话|一句|句)?[：:]\s*[^“「『"]/u.test(
        tail,
      )
        ? tail
        : tail.replace(actionEnd, '');
    const action = literal.replace(/^(?:(?:你就|你要|请你|麻烦你|你|请|就)\s*)+/u, '');
    if (
      action.length < 2 ||
      action.length > 100 ||
      action.includes(cue) ||
      /(?:不知道|是不是|可不可以|行不行|好不好|我能否|你觉得|你认为)/u.test(action)
    )
      continue;
    const speech = spokenVerb.test(action) || /^(?:先|只)?列/u.test(action);
    if (!speech && !(actionLead.test(tail) && /^(?:先|把|给我|帮我|替我)/u.test(action))) continue;
    // A question spoken by the assistant can be quoted. A question asking
    // whether to create the agreement is not itself a declaration.
    if (/[？?]/u.test(action) && !/[“「『"][^“”「」『"\n]+[？?][”」』"]$/u.test(action)) continue;
    if (secondAction.test(action) || /(?:别再|不要再|不再)/u.test(action))
      return { key, cue, action, state: 'restricted' };
    if (external.test(action))
      return { key, cue, action, ...(condition && { condition }), state: 'external' };
    // Keep modifiers on the same speech act, but never turn another sentence
    // or a separate instruction into implicit authority.
    const remainder = action
      .split(/[，,。；;]/u)
      .slice(1)
      .filter((p) => p.trim());
    if (
      remainder.some(
        (part) =>
          !/^(?:里面|其中|记得|要|务必|并用|用|不用|不要解释)/u.test(part.trim()) ||
          (actionLead.test(part.trim()) && spokenVerb.test(part.trim())),
      )
    )
      return { key, cue, action, state: 'restricted' };
    return {
      key,
      cue,
      action,
      ...(condition && { condition }),
      state: speech ? 'live' : 'request',
    };
  }
  // A recognizable standing agreement with an unsupported operation still
  // belongs to the private behavior channel. It must not be archived as a
  // freely quotable fact simply because we cannot perform the action.
  return { key, cue, action: text, state: 'restricted' };
}

export function invokesSpokenCue(text: string, cue: string, condition?: string): boolean {
  if (typeof text !== 'string' || typeof cue !== 'string') return false;
  const folded = (s: string) =>
    norm(s)
      .replace(/[。！!.]+$/u, '')
      .trim();
  if (condition) {
    const clauses = text
      .split(/[，,。；;]/u)
      .map(folded)
      .filter(Boolean);
    return (
      clauses.length === 2 && clauses.includes(folded(condition)) && clauses.includes(folded(cue))
    );
  }
  if (folded(text) === folded(cue)) return true;
  const invocation =
    /^(?:按|照)(?:我们|之前|先前|原来)?(?:的)?约定[，,：:\s]+我(?:现在)?(?:说|发)[：:\s]*([“「『"])(.{2,72})([”」』"])[。！!.]?$/u.exec(
      text.trim(),
    );
  return Boolean(
    invocation &&
      { '“': '”', '「': '」', '『': '』', '"': '"' }[invocation[1]] === invocation[3] &&
      folded(invocation[2]) === folded(cue),
  );
}
