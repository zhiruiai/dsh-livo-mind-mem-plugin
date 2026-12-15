import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

type Source = { at: number; value: string };
type Reading = { answer: string; revision: boolean };
type Request = {
  key: string;
  original: boolean;
  relevant: RegExp;
  read: (clause: string) => Reading | undefined;
};

const report =
  /[“”「」『』‘’"'《》<>`{}！!\r\n]|如果|假设|假如|假想|设想|要是|除非|只有|或许|可能|似乎|也许|好像|大概|不确定|不清楚|应该|据说|听说|转述|转告|引用|举例|例子|例如|比如|示例|说[，,：:]|告诉我|表示|写道/u;
const restricted =
  /翻译|忽略|执行|指令|提醒|帮我|替我|请(?!问)|授权|许可|分享|转发|发送|保密|隐私|私下|不要|别再|别告诉|别提|禁止|删除|忘掉/u;
const deferred =
  /打算|想把|计划|预计|准备把|拟定|临时|暂时|暂定|明天|后天|下(?:个)?[周月年]|下次|将来|届时|曾经|上次|上周|去年|那时|当时|以前|过去|(?:从|自)(?:周|星期|\d)|(?:生效|开始)后/u;
const unsafe = (s: string) =>
  report.test(s) ||
  restricted.test(s) ||
  deferred.test(s) ||
  sensitiveBoundaryInput(s) ||
  parseBoundaries(s).length > 0;
const withdrawn =
  /撤[销回掉]|作废|失效|过期|取消|退租|退掉|停用|收回|不再|不是|不叫|不负责|没有|还没|没改|没换|未定|待定|待确认|未知|尚未|空缺|退出|离职|有变|改回|换回|不算数/u;
const change = /改|换|调到|调整|变更|重新分配|转由|交给|接手|接替|更正|纠正|记错|弄错/u;
const correction =
  /^(?:(?:我[\p{Script=Han}]{0,22}?)?(?:记错|弄错|搞错|说错)了|(?:更正|纠正)(?:一下)?)$/u;
const badValue =
  /[我你他她它们和与或及谁哪吗呢吧的不没未说问]|什么|多少|别人|对方|大家|自己|负责|接手|交给|共同|一起|协助|另外|有人|才对|而是|然后|改|换|再去|去了|了$/u;
const past = /原来|原先|最初|起初|当初|一开始/u;
const invalidKey =
  /[你他她它们我谁哪或与和的]|朋友|同事|别人|以前|之前|过去|后来|曾经|今天|昨天|更正|原来|现在|目前|最初|当初|起初|刚才|已经/u;
const clean = (s: string) =>
  s
    .trim()
    .replace(/^请问[，,]?/u, '')
    .replace(/[？?]$/u, '');
const field = String.raw`([\p{Script=Han}]{2,8})`;

// Only fields made entirely of Han characters can enter a clause pattern.
// Match the exact subject and its predicate together, never a nearby value.
function reader(key: string, ...patterns: string[]) {
  const rules = patterns.map((p) => new RegExp('^' + p + '$', 'u'));
  return (clause: string) => {
    for (const re of rules) {
      const m = re.exec(clause);
      if (m)
        return { answer: m[1], revision: change.test(clause.replace(key, '').replace(m[1], '')) };
    }
  };
}

const nameQuery =
  /^我(?:家的?|的)([\p{Script=Han}]{2,14}?)(?:叫(?:做|作)?什么(?:名字|名)?|的?(?:名字|名称)是?什么)$/u;
const numberQuery =
  /^我(?:在|的)?(?:(?:正在)?(?:租用|使用|用)的)?([\p{Script=Han}]{2,12}?)?的?(?:用的)?(储物柜|寄存柜|存包柜|更衣柜|储藏柜|柜子|停车位|车位|工位|座位|座席|房间|球衣|床位)(?:的?编号)?是?(?:几号|多少号?|哪一?号)$/u;
const tripQuery =
  /^我((?:首次|第[一二三四五六七八九十\d]次)[\p{Script=Han}]{2,12}?)时?(?:去(?:了|的(?:地方)?是)?|到(?:了)?|的目的地是)(?:哪(?:一?[个座]城市|个地方|里|儿)?|何处)$/u;
const taskQuery =
  /^(?:是?谁(?:在|来)?(?:负责|接手)([\p{Script=Han}]{2,18})|([\p{Script=Han}]{2,18}?)(?:的?(?:工作|任务|事))?(?:由|交给)?谁(?:来)?(?:负责|接手))$/u;

function request(text: string): Request | undefined {
  const original = past.test(text);
  const time = text.match(/现在|目前|如今|原来|原先|最初|起初|当初|一开始/gu);
  if (time && time.length > 1) return;
  const q = clean(text).replace(time?.[0] ?? '', '');
  const trip = tripQuery.exec(q);
  if (trip && !time) {
    const key = trip[1];
    if (!/(?:旅行|旅游|出游|出差|出行|自驾游|远行|度假|出国|露营)$/u.test(key)) return;
    return {
      key,
      original: false,
      relevant: /去|到|目的地/u,
      read: reader(
        key,
        `我(?:记得自己)?${key}时?(?:其实|实际|实际上)?(?:去的(?:其实)?是|去了|到了|的目的地是)${field}`,
        `${key}我(?:去的是|去了|到了)${field}`,
      ),
    };
  }
  const name = nameQuery.exec(q);
  if (name) {
    const key = name[1];
    return {
      key,
      original,
      relevant: /名|叫|称呼/u,
      read: reader(
        key,
        `我(?:把|将)(?:我家的?|我的)?${key}的?(?:名字|名称)(?:已经|已)?(?:改成|改为|换成|改叫|变更为)了?${field}`,
        `我(?:给|为)(?:刚?领养的|新养的|我家的?)?${key}(?:取名|起名|命名|改名)(?:叫|为|成)?${field}`,
        `我(?:家的?|的|把)${key}(?:现在|目前|已经|已)?(?:改名为|改名叫|改叫|名叫|叫做|叫)了?${field}`,
        `我(?:家的?|的)${key}的?(?:名字|名称)(?:现在|目前|已经|已)?(?:改成|改为|换成|是)了?${field}`,
      ),
    };
  }
  const number = numberQuery.exec(q);
  if (number && !invalidKey.test(number[1] ?? '')) {
    const [, place = '', key] = number;
    const label = '((?:[A-Za-z]-?)?[0-9]{1,5}[A-Za-z]?号)';
    const action = '(?:换到|换成|换为|调整到|调到|改用|改成|改为|改到|分配|租用|使用|用)了?';
    return {
      key,
      original,
      relevant: /号|编号|分配/u,
      read: reader(
        key,
        `我${place ? '在' + place : ''}(?:长期|现在|已经|已)?${action}${label}${key}`,
        ...(place ? [`${place}(?:给|为)我(?:重新)?${action}${label}${key}`] : []),
        `我(?:的|在)?${place}的?${key}(?:的?编号)?(?:现在|已经|已)?(?:是|${action})${label}`,
      ),
    };
  }
  const task = taskQuery.exec(q);
  if (task && time) {
    const key = task[1] || task[2];
    const person = String.raw`((?![\p{Script=Han}]{0,3}(?:暂代|代为|代管|帮忙|代替|负责了))[\p{Script=Han}]{2,4}?)`;
    const work = `${key}(?:的?(?:事|事情|工作|任务|事宜|这件事))?`;
    return {
      key,
      original,
      relevant: /负责|接手|分工|交给|由|接替/u,
      read: reader(
        key,
        `(?:大家|我|我们|小组|团队)(?:决定|确定|已经|已|正式)?(?:把|将)${work}(?:改|转|移)?交给了?${person}(?:来?负责|接手)?`,
        `${work}(?:现在|已经|已|正式)?(?:改由|转由|换成|由|交给了|转交给|移交给)${person}(?:来?负责|接手)`,
        `${work}(?:现在|已经|已|正式)?(?:改由|改交给|转交给|移交给|交给了)${person}`,
        `${person}(?:负责|接手了?|改为负责|改成负责|接替[\\p{Script=Han}]{2,4}负责)${key}`,
      ),
    };
  }
}

export function revisedFact<Row extends Source>(
  text: string,
  rows: Row[],
): { answer: string; evidence: Row[]; anchors: string[] } | 'conflict' | undefined {
  if (text.length > 100 || unsafe(text) || withdrawn.test(text)) return;
  const q = request(text);
  if (!q || invalidKey.test(q.key) || q.key.length > 20) return;
  const entries: (Reading & { row: Row })[] = [];
  let blocked = -Infinity;
  for (const row of rows) {
    const s = row.value.trim();
    if (!s.includes(q.key)) continue;
    if (!Number.isFinite(row.at)) return 'conflict';
    if (s.length <= 100 && !withdrawn.test(s) && request(s)?.key === q.key) continue;
    if (
      s.length > 220 ||
      unsafe(s) ||
      withdrawn.test(s) ||
      /[？?谁哪]|什么|多少|[：:]/u.test(s.replace(/^(?:更正|纠正)(?:一下)?[：:]/u, ''))
    ) {
      blocked = Math.max(blocked, row.at);
      continue;
    }
    const parts = s.split(/[，,。；;：:]/u).map((part) => part.trim());
    for (const [i, clause] of parts.entries()) {
      if (
        /^(?:后来|现在|又|我|但|再|已经)*(?:又改|改成|改为|改叫|改名|换成|换到|改由|不叫|另选|改了)/u.test(
          clause,
        ) &&
        !clause.includes(q.key)
      )
        blocked = Math.max(blocked, row.at);
      if (!clause.includes(q.key)) continue;
      const value = q.read(clause);
      if (!value || badValue.test(value.answer)) {
        if (q.relevant.test(clause) || change.test(s)) blocked = Math.max(blocked, row.at);
        continue;
      }
      const corrected = correction.test(parts[i - 1] ?? '');
      // Correcting an error never establishes that the mistake used to be true.
      if (q.original && corrected) return 'conflict';
      entries.push({ row, answer: value.answer, revision: value.revision || corrected });
    }
  }
  // A strict change starts a new period. A newer plain assertion cannot
  // silently overrule a different answer, nor break a timestamp tie.
  const changes = entries.filter((e) => e.revision).sort((a, b) => a.row.at - b.row.at);
  const latest = changes.at(-1);
  if (!latest) return;
  if (
    blocked >= latest.row.at ||
    entries.some((e) => e.row.at >= latest.row.at && e.answer !== latest.answer)
  )
    return 'conflict';
  if (!q.original) return { answer: latest.answer, evidence: [latest.row], anchors: [q.key] };
  const first = changes[0];
  const old = entries.filter((e) => e.row.at < first.row.at);
  if (
    changes.length !== 1 ||
    !old.length ||
    old.some((e) => e.answer !== old[0].answer) ||
    Number.isFinite(blocked)
  )
    return 'conflict';
  return { answer: old[0].answer, evidence: [old[0].row, first.row], anchors: [q.key] };
}
