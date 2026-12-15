import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

const question =
  /(?:运费|邮费|费用|票价|车费|金额|花费)(?:是|有|为|到底是)?多少(?:钱|元|块钱?)?[？?]?$/u;
const pair =
  /(?:寄到|发往|寄往|送到|运到|寄给|给|^)([\p{Script=Han}]{2,8}?)(?:和|与|、)([\p{Script=Han}]{2,8}?)(?:的)?(?:两[笔份件张趟次单])?(运费|邮费|费用|票价|车费|金额|花费)(?:加起来|合起来|合计|总计|一共)(?:只有|是|为|共)?\s*[零〇一二两三四五六七八九十百千万\d.]+\s*(?:元|块钱?)[。.]?$/u;
const allocation =
  /平分|均分|平均|一样|相同|相等|各半|一半|比例|分摊|各付|各自|分别|对半|等额|[倍折成]|比.+[贵便宜多高少低]|\d|[元块角分圆]|[一二两三四五六七八九十百千万]十|免费|免邮|包邮|不用钱|无偿|零[钱费]|改了|更正|取消|撤销|作废/u;

export function individualCostQuestion(text: string): boolean {
  return (
    text.length <= 72 &&
    question.test(text) &&
    !/一共|总共|总计|一起|合计|加起来|两笔|各自|平均|假设|如果|估计|平分|均分|合起来|[\d元块]|[和与、]|分别|翻译|模拟|转述/u.test(
      text.replace(question, ''),
    ) &&
    !sensitiveBoundaryInput(text) &&
    !parseBoundaries(text).length
  );
}

// Knowing x + y does not identify x. Only veto a single-cost lookup when
// the complete eligible history contains one unambiguous total and no
// share, equal split, correction, or other possible operand.
export function aggregateOnly(text: string, rows: readonly { value: string }[]): boolean {
  if (!individualCostQuestion(text)) return false;
  const clauses = rows.flatMap((row) =>
    row.value
      .split(/[，,；;。！!\n]/u)
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const matches = clauses.flatMap((s, index) => {
    if (s.length > 80 || sensitiveBoundaryInput(s) || parseBoundaries(s).length) return [];
    const m = pair.exec(s);
    if (!m || !text.includes(m[3]) || m[1] === m[2] || text.includes(m[1]) === text.includes(m[2]))
      return [];
    if (/不是|可能|大概|估计|以前|更正|各|均|假如|如果|按|一半|平分|分摊|比如/u.test(s)) return [];
    return [{ index, first: m[1], second: m[2] }];
  });
  if (matches.length !== 1) return false;
  const { index, first, second } = matches[0];
  return !clauses.some(
    (s, i) =>
      i !== index &&
      !individualCostQuestion(s) &&
      (s.includes(first) ||
        s.includes(second) ||
        /其中|前者|后者|另[一两]?[笔个件]|一人|每[笔个件人]|各|均|平分|对半|相同|一样|等额|都[是有付花]|分摊|免邮|包邮|免费|更正|取消|撤销|作废|一半|相等|这两|那两|一笔/u.test(
          s,
        )) &&
      allocation.test(s),
  );
}
