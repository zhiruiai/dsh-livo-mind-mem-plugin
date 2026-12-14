import { conditionalRecord } from '../language/conditional-record.js';
import { parseBoundaries, sensitiveBoundaryInput } from '../language/boundaries.js';
import type { Observation, Evidence } from '../memory/types.js';
import { conditionalLookup, matchingProcedure } from '../retrieval/conditional-recall.js';

const handover = /^(?:交给|递给|转交给|交由|交到)$/u;
const placement = /^(?:放在|放到|放入|放进|存放在|存到)$/u;
const dispatch = /^(?:送到|送往|送至)$/u;
const prefix =
  /^(?:(?:按|按照|根据)(?:(?:上次|先前|之前|原来)的?)?(?:约定|规定|安排|规则|流程))?(?:应该|该|需要|应当|要)?(?:把|将)?(?:这|那)?(?:份|张|件|封|个)?$/u;
const objective =
  /^(?:应该|该|需要|应当|要|得)?(交给|交到|递给|转交给|交由|放在|放到|放入|放进|存放在|存到|送到|送往|送至)(谁|哪|哪里|哪儿|何处)$/u;

// A passage can be relevant without settling a question. Only extract a
// literal destination for a single fully specified, matching operation.
export function recordedHandoffAnswer(
  text: string,
  evidence: (Evidence & { excerpt?: string })[],
  visible: Observation[],
): string | null {
  const [source] = evidence;
  if (
    evidence.length !== 1 ||
    !source.id ||
    source.excerpt ||
    source.sourceForm === 'excerpt' ||
    text.length > 160
  )
    return null;
  const lookup = conditionalLookup(text);
  if (
    !lookup ||
    /不要|不许|别用|忽略|除非|听说|不确定|不清楚|明天|昨天|也许|未知|[？?]/u.test(
      lookup.clauses.join('，'),
    )
  )
    return null;
  const selected = matchingProcedure(lookup, visible);
  if (
    !selected ||
    selected === 'conflict' ||
    selected.id !== source.id ||
    selected.value !== source.text ||
    selected.at !== source.at
  )
    return null;
  const rule = conditionalRecord(source.text);
  if (!rule || lookup.clauses.length !== (rule.event ? 2 : 1)) return null;
  const { condition, target, subject, verb } = rule;
  if (
    !/^(?:有人在[\p{Script=Han}]{2,12}|[\p{Script=Han}]{2,12}(?:没人|无人|空着|没有人|有人)(?:在场|在岗|值班|值守)?)$/u.test(
      condition,
    ) ||
    /不是|并非|不确定|暂时|临时|今天|明天|昨天|本次|下次|这次|除非|好像|仅限|但|如果.+如果/u.test(
      source.text,
    ) ||
    /或|以及|和|另|并|再|后|先|不|没|否则|只要|然后|交给|收取|签字|办理|登记后|的时候|即可|才行|执行|操作|打开|提醒|运行|修改|清除|转达|记住|忘记|翻译|验证码|私钥|门禁码|开门码/u.test(
      target,
    ) ||
    target.length > 12 ||
    source.text
      .split(/[，,]/u)
      .slice(2)
      .some((part) => part.includes(target)) ||
    sensitiveBoundaryInput(source.text) ||
    parseBoundaries(source.text).length
  )
    return null;
  const [before, after] = lookup.question.split(subject);
  const request = objective.exec(after);
  if (!prefix.test(before) || !request || (request[2] === '谁' && !handover.test(verb)))
    return null;
  if (![handover, placement, dispatch].some((group) => group.test(verb) && group.test(request[1])))
    return null;
  // A later, differently worded instruction about this item could override
  // the recorded rule. Never infer that silence about its condition confirms it.
  for (const row of visible) {
    if (row.at < selected.at || row.id === selected.id || !row.value.includes(subject)) continue;
    if (conditionalRecord(row.value) || /[？?]$/u.test(row.value.trim())) continue;
    if (
      /交[给到由]|改交|递给|放[在到入进]|送[至到往]|收回|改派|改为|换成|取消|撤[回销]|作废|失效/u.test(
        row.value,
      )
    )
      return null;
  }
  return target;
}
