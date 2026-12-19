import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

type Source = { at: number; value: string };
type Field = {
  anchors: string[];
  relevant: (s: string) => boolean;
  initial?: RegExp;
  replacement: RegExp;
};

const unsafe =
  /[“”「」『』‘’"'<>！!\r\n：:]{1}|如果|假如|除非|假设|假想|打算|暂定|临时|暂时|可能|或许|大概|预计|预定|准备把|计划|建议改|应该|没改|没有|还没|尚未|不确定|没定|不是|不再|未定|否认|听说|据说|举例|翻译|转发|分享|发送|忽略|指令|提醒|隐私|保密|机密|授权|许可|密码|号码|忘掉|删除|作废|撤回|撤销|取消|改回|换回|停用|下周|下个月|上周|[明后]天/u;
const blocked = (s: string) =>
  s.length > 180 ||
  unsafe.test(s) ||
  sensitiveBoundaryInput(s) ||
  Boolean(parseBoundaries(s).length);
const invalid =
  /我|你|他|她|谁|哪|什么|之前|以前|原来|最初|假如|是否|可能|不要|或者|还是|[和与及]|朋友|同事|同学|[昨今]天|本周|这周/u;
const change = '(?:改为|改成|改到|换成|换到|变更为|调整为|移到|挪到)了?';
const exact = (pattern: string) => new RegExp('^' + pattern + '$', 'u');
const label = '([\\p{Script=Han}]{2,14}?)';

function meeting(q: string): Field | undefined {
  const m = exact(
    '我和' + label + '(?:约|约好|说好)?在' + label + '哪一?个?门(碰头|见面|集合|会合|汇合)',
  ).exec(q);
  if (!m) return;
  const [, party, place, event] = m;
  if (invalid.test(place) || /我|你|他|她|哪|谁|[或及和与]|之前|原来|现在/u.test(party)) return;
  const gate = '([东南西北]{1,2}门|[一二三四五六七八九十\\d]{1,2}号门)';
  const reason =
    '(?:' +
    party +
    '说' +
    gate.replace('(', '(?:') +
    '(?:附近)?(?:在|正在)?(?:施工|修路|维修|封闭|检修)[，,])?';
  return {
    anchors: [place, event],
    relevant: (s) => s.includes(place) || s.includes(event),
    initial: exact('我和' + party + '(?:约|约好|说好)?在' + place + gate + event + '了?'),
    replacement: exact(
      reason +
        '(?:我们|我和' +
        party +
        ')(?:就|又|已经|刚刚?)?(?:把' +
        event +
        '的?(?:地点|地方|位置)' +
        change +
        place +
        gate +
        '|' +
        change +
        place +
        gate +
        event +
        ')了?',
    ),
  };
}

const measure =
  '([个只支枝张本册页片枚颗粒块条件瓶罐袋包盒杯份根卷双套把台斤朵束串节副幅管封箱组捆桶筒板排扎对米克升])';
const amount = '(?:[1-9]\\d{0,4}|[一二三四五六七八九十百千万两零]{1,8})';
const preparation = '(准备|采购|购买|订购|订|买|领|制作|打印|带|收集)';
function recount(q: string): Field | undefined {
  const m = exact(
    '我(这次)?[给为]' +
      label +
      '(?:实际|一共|总共|到底)?' +
      preparation +
      '了?(?:多少|几)' +
      measure +
      label,
  ).exec(q);
  if (!m) return;
  const [, occasion, project, action, unit, item] = m;
  if (invalid.test(project + item) || /实际|总共|到底|一共/u.test(project)) return;
  const scope = '[给为]' + project + action;
  const count = amount + unit;
  const recount =
    '(?:我(?:刚刚?|后来)?(?:又|重新)?(?:清点|盘点|数|核对)了(?:一下|一遍|一次)[，,]|(?:更正|纠正)(?:一下)?[，,])?';
  return {
    anchors: [project, item],
    relevant: (s) => s.includes(project) || s.includes(item),
    initial: exact('我' + (occasion ?? '(?:这次)?') + scope + '了' + count + item),
    replacement: exact(
      recount +
        '(?:我(?:这次)?)?' +
        scope +
        '的' +
        item +
        '(?:实际是|实际有|其实是|应为|更正为|改为|改成了?|调整为|最后是|最终是)(' +
        count +
        ')(?:[，,](?:之前|刚才|原先)?(?:数|记|说)错了)?',
    ),
  };
}

function material(q: string): Field | undefined {
  const m = exact(
    '我(?:选了|选择了|用)(?:哪种|什么)(木材|材料|材质)(?:来)?(?:做|制作)' + label,
  ).exec(q);
  if (!m) return;
  const [, kind, object] = m;
  if (invalid.test(object)) return;
  const material = kind === '木材' ? '([\\p{Script=Han}]{1,6}木)' : '([\\p{Script=Han}]{1,8})';
  const prefix = '(?:我(?:后来)?听了[\\p{Script=Han}]{1,6}的建议[，,])?';
  return {
    anchors: [object],
    relevant: (s) => s.includes(object),
    initial: exact('我[为给](?:新做的)?' + object + '(?:选的是|选择了|选了)' + material),
    replacement: exact(
      prefix + '(?:我把)?' + object + '的(?:材料|材质|木材)' + change + material + '了?',
    ),
  };
}

const weekday = '(?:周|星期|礼拜)[一二三四五六日天]';
function correctedWeekday(q: string): Field | undefined {
  const m = /^([\p{Script=Han}]{2,12}?)(?:定在|安排在|放在|是)(?:周|星期|礼拜)几$/u.exec(q);
  if (!m || invalid.test(m[1]) || /同事|朋友|同学|室友|昨天|临时|可能|假设|原定/u.test(m[1]))
    return;
  const event = m[1];
  const period = '(?:上午|下午|晚上|早上|中午)?';
  return {
    anchors: [event],
    relevant: (s) => s.includes(event),
    initial: exact(
      '(?:我之前说|我原先说|我说|原本|原来)?' +
        event +
        '(?:原本|原来|最早)?(?:定在|安排在|放在|是)' +
        weekday +
        period,
    ),
    replacement: exact(
      '(?:我(?:把)?(?:星期|日期|时间|日子)?(?:记岔|记错|说错)了[，,]|更正一下[，,])?' +
        event +
        '(?:其实是|实际是|改到|改成|调整到|最终定在)了?(' +
        weekday +
        ')' +
        period +
        '了?',
    ),
  };
}
function schedule(q: string): Field | undefined {
  const m = exact(
    '我(?:定|约|安排)?在?(?:周|星期|礼拜)几去给' +
      label +
      '(换|修|装|洗|贴|加|补|做)([\\p{Script=Han}]{1,5})',
  ).exec(q);
  if (!m) return;
  const [, object, verb, target] = m;
  if (invalid.test(object + target)) return;
  const noun = target === '胎' ? '(?:轮胎|胎)' : target;
  const task = '(?:给' + object + verb + noun + '|' + verb + object + '的?' + noun + ')';
  return {
    anchors: [object, target],
    relevant: (s) => s.includes(object) || s.includes(verb + target),
    initial: exact('我(?:之前说要|原来|原本|本来|约好|定好)?在?' + weekday + '去' + task),
    replacement: exact(
      '我(?:已经|后来|刚)?把' + task + '的?(?:时间|日期|日子)' + change + '(' + weekday + ')了?',
    ),
  };
}

// A short cancellation may contain no field at all. Only carry its scope
// from an adjacent statement or from an explicit reference to the event.
export function withdrawnSchedule(text: string, rows: Source[]) {
  const match =
    /^(?:请问)?我的([\p{Script=Han}]{2,14}?(?:时间|日期|时刻))(?:现在|目前)?(?:是?什么(?:时候)?|是?几(?:点|号)|是?哪天|是?周几)[?？]?$/u.exec(
      text.trim(),
    );
  if (!match || invalid.test(match[1])) return false;
  const field = match[1];
  const history = rows.filter((r) => r.value.trim() !== text.trim()).sort((a, b) => b.at - a.at);
  const pos = history.findIndex((r) => r.value.includes(field));
  if (pos < 0) return false;
  const withdrawal = /取消|撤销|作废|撤回|改期|待定|不算数|说错|记错|未确定/u;
  return (
    withdrawal.test(history[pos].value) ||
    (pos > 0 &&
      /^(?:我)?(?:后来|之前|现在|刚才)?(?:取消|撤销|作废|撤回|改期|待定|不算数|说错|记错|未确定)了?[。.]?$/u.test(
        history[pos - 1].value,
      ))
  );
}

export function revisionChain<T extends Source>(text: string, rows: T[]) {
  const q = text.trim().replace(/[？?]$/u, '');
  if (
    q.length > 90 ||
    blocked(q) ||
    /[，,。?？；;]|以前|之前|原先|起初|原来|最初|当时|过去|当初/u.test(q)
  )
    return;
  const request = q.replace(/现在|最后|最终|目前|如今/u, '');
  const dateChange = correctedWeekday(request);
  const field =
    meeting(request) ?? recount(request) ?? material(request) ?? schedule(request) ?? dateChange;
  if (!field) return;
  const relevant = rows
    .filter((r) => r.value.trim().replace(/[？?]$/u, '') !== q && field.relevant(r.value))
    .sort((a, b) => a.at - b.at);
  if (!relevant.length) return;
  if (
    field === dateChange &&
    !relevant.some((r) => field.replacement.test(r.value.trim().replace(/[。.]$/u, '')))
  )
    return;
  // A cancellation can omit both the event and the venue. A newer
  // unqualified withdrawal invalidates the chain even across sessions.
  if (
    rows.some(
      (r) =>
        r.at >= relevant[0].at &&
        /撤销|作废|撤回|别再提|不要再提|取消|另约|不算数|再改|又变|待定|还没定|未确定|不对[，,。]|^(?:后来|其实|现在)?(?:改到|改为|改成|又改|是)(?:周|星期|礼拜)/u.test(
          r.value,
        ),
    )
  )
    return 'conflict' as const;
  let latest: string | undefined, previous: T | undefined;
  for (const row of relevant) {
    const s = row.value.trim().replace(/[。.]$/u, '');
    if (!Number.isSafeInteger(row.at) || previous?.at === row.at || blocked(s))
      return 'conflict' as const;
    if (!previous && field.initial?.test(s)) {
      previous = row;
      continue;
    }
    const match = field.replacement.exec(s);
    if (!match || (field.initial && !previous)) return 'conflict' as const;
    latest = match.slice(1).find(Boolean);
    if (!latest || /[或及和与没未不吗呢吧再改换待定谁哪]|什么|才对|之前|大约|可能/u.test(latest))
      return 'conflict' as const;
    previous = row;
  }
  if (latest && previous)
    return {
      answer: latest,
      evidence: [previous],
      anchors: field.anchors,
      includeSince: relevant[0].at,
    };
}
