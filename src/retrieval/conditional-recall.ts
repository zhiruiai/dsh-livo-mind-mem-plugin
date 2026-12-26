import type { Observation } from '../memory/types.js';
import { conditionalRecord } from '../language/conditional-record.js';

// Normalize only a complete situational clause. Substring matches would turn
// “并非无人值班” into an assertion that nobody is there.
function situation(clause: string) {
  return clause
    .trim()
    .replace(/^(?:现在|目前|眼下|今天|这会儿)/u, '')
    .replace(/已经|正在/gu, '')
    .replace(/了$/u, '')
    .replace(/^有人在([\p{Script=Han}]{2,12})$/u, '$1有人')
    .replace(/(?:空无一人|空着|没有人|没人|无人)(?:在场|在岗|值班|值守)?$/u, '无人')
    .replace(/有人(?:在场|在岗|值班|值守)$/u, '有人');
}

interface Lookup {
  question: string;
  circumstances: Set<string>;
  clauses: string[];
}

export function conditionalLookup(text: string): Lookup | undefined {
  if (
    !/约定|约好|规定|规则|流程|安排|说好|(?:交[给到由]|放[在到进]|送[往到去]|走|寄到)(?:哪|谁|何处)/u.test(
      text,
    ) ||
    /[“”「」『』"\n]|如果|假如|假设|要是|举例|比如|翻译|据说|听说|转述|请你|帮我|替我|原话|许可|授权|同意|批准|允许|作废|撤销|取消|不再|也许|可能|是否/u.test(
      text,
    )
  )
    return;
  const clauses = text
    .trim()
    .replace(/[？?]$/u, '')
    .split(/[。；;，,]/u);
  const question = clauses.pop();
  if (!question || !/哪|谁|何处|怎么|如何|什么/u.test(question) || !clauses.length) return;
  // “归谁保管，放在哪里” asks two questions. No condition was asserted.
  if (
    clauses.length === 1 &&
    !/若|当|约定|规则|规定|安排|流程/u.test(clauses[0]) &&
    /(?:归|由)谁(?:保管|负责|照看|看管)$/u.test(clauses[0])
  )
    return;
  return { question, circumstances: new Set(clauses.map(situation)), clauses };
}

export function matchingProcedure(lookup: Lookup, rows: Observation[]) {
  let match: Observation | undefined;
  let subject: string | undefined;
  let cutoff: number | undefined;
  let partial = false;
  for (const row of rows) {
    const rule = conditionalRecord(row.value);
    if (!rule || !lookup.question.includes(rule.subject)) continue;
    const condition = situation(rule.condition);
    if (!lookup.circumstances.has(condition)) continue;
    const presence = /^(.+)(有人|无人)$/u.exec(condition);
    if (
      presence &&
      lookup.circumstances.has(presence[1] + (presence[2] === '有人' ? '无人' : '有人'))
    )
      return 'conflict';
    // Match the event verbatim, before stripping any temporal markers. An
    // additional clause could qualify or contradict the observed condition.
    if (
      rule.event &&
      (lookup.clauses.length !== 2 ||
        !lookup.clauses.some((clause) =>
          [rule.event + '时', rule.event + '的时候'].includes(clause.trim()),
        ))
    ) {
      partial = true;
      continue;
    }
    // A generic “借阅卡” rule cannot settle a question about “临时借阅卡”.
    // A separate, exact rule for the more specific item can still win.
    const [prefix, suffix, repeat] = lookup.question.split(rule.subject);
    if (
      repeat !== undefined ||
      (prefix &&
        !/(?:约定|约好|规定|规则|流程|安排|说好|把|将|查一下|请问|[这那][份个张件封])$/u.test(
          prefix,
        )) ||
      !/^(?:应|该|要|得|需|由|交|放|送|走|寄|改|转|存|定|去|到|在|怎|如何|是|往|哪)/u.test(suffix)
    ) {
      partial = true;
      continue;
    }
    if (subject && subject !== rule.subject) return 'conflict';
    if (!subject) {
      subject = rule.subject;
      // Observations arrive newest first. A new agreement can be made after
      // a withdrawal, but an earlier one must never displace it.
      cutoff = rows.find(
        (other) =>
          !conditionalRecord(other.value) &&
          (other.value.includes(rule.subject) ||
            (!!rule.event &&
              other.value.includes(rule.event) &&
              /安排|约定|流程|规定/u.test(other.value))) &&
          /撤回|撤销|作废|取消|不再|失效|更正|改交|改为|改成|改由|换成|改放|改送|(?:现在|以后|改)(?:要|该)?(?:交给|送到|放在)/u.test(
            other.value,
          ),
      )?.at;
    }
    if (cutoff != null && row.at <= cutoff) return match ?? 'conflict';
    if (match && match.value !== row.value) return 'conflict';
    match ??= row;
  }
  return match ?? (partial ? 'conflict' : undefined);
}
