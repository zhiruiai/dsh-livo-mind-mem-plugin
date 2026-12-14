import type { Evidence, Observation } from '../memory/types.js';
import { schedulePeriod } from '../language/chinese-factual-evidence.js';

// Selection can suggest a complete sentence to a reader. A literal answer
// additionally requires an unqualified weekday and a single time in the
// relevant clause. Do not interpret dates, relative times or alternatives.
const weekdayTime =
  /每?(?:周|星期|礼拜)[一二三四五六日天](?:清晨|凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)?(?:[零一二三四五六七八九十两\d]{1,3}点(?:半|[零一二三四五六七八九十两\d]{1,3}分)?)?/gu;

export function recordedPeriodAnswer(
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
    !/什么时候|什么时间|几点|何时/u.test(text)
  )
    return null;
  const row = schedulePeriod(text, visible);
  if (
    !row ||
    row === 'conflict' ||
    row.id !== source.id ||
    row.at !== source.at ||
    row.value !== source.text ||
    /上周|下周|本周|这周|上星期|下星期|上礼拜|下礼拜|下个|暂定|临时|大概|左右|预计|最早|最晚|仅|除了|除外|或者|还是|另行|可能|只限|本次|这次|下次|[；;！!]/u.test(
      row.value,
    )
  )
    return null;
  const parts = row.value.replace(/[。.]$/u, '').split(/[，,]/u);
  const weekly =
    /^我(?:以前|原来|原先|原本|从前)/u.test(parts[0]) ||
    (parts.length === 2 && /^我(?:就|已经|已)?改(?:成|为|到)/u.test(parts[1]));
  if (
    !weekly &&
    parts.length > 1 &&
    (parts.length !== 2 ||
      !/^(?:周|星期|礼拜)[一二三四五六日天][^，,。]{0,8}留给[\p{Script=Han}]{2,10}$/u.test(
        parts[1],
      ))
  )
    return null;
  const clause = weekly ? parts.at(-1)! : parts[0];
  const times = [...clause.matchAll(weekdayTime)];
  if (times.length !== 1) return null;
  const time = times[0][0];
  const [lead, tail] = clause.split(time);
  if (
    !/(?:原定|原先|原来|以前|原本|从前|改期到|改到|调到|调整到|调整为|移到|推迟到|提前到|改为|改成)(?:了|排在|定在|在)?$/u.test(
      lead,
    ) ||
    (weekly
      ? !time.startsWith('每') || !/^(?:去|到|在)[\p{Script=Han}]{2,20}$/u.test(tail)
      : tail !== '') ||
    (text.includes('几点') && !time.includes('点')) ||
    !/清晨|凌晨|早上|上午|中午|下午|傍晚|晚上|夜里|点/u.test(time)
  )
    return null;
  return time;
}
