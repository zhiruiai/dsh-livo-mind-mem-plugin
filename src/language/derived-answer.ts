import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { budgetPlan } from './budget-plan.js';
import { durationPlan } from './duration-plan.js';
import { scalingPlan } from './scaling-plan.js';
import { usageBalance } from './usage-balance.js';
import { eventCalculation } from './event-calculation.js';
import { quantityAnswer } from './quantities.js';
import { measurement } from './measurement.js';

type Source = { at: number; value: string };
type Plan = {
  op: 'endTime' | 'subtract' | 'multiply';
  left: number;
  right: number;
  unit: string;
  anchors: string[];
};

const unsafe =
  /[\r\n<>“”「」『』"'!！?？]|假如|如果|假设|比如|例如|可能|大概|差不多|或许|听说|据说|举例|不确定|没定|暂定|撤回|取消|作废|授权|提醒|发布|执行|转发|删除|忽略|指令|隐私|保密|忘掉|别再|转账|付款|支付|帮我/u;
const blocked = (s: string) =>
  s.length > 150 || unsafe.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length > 0;
const numberMarker = /[零一二两三四五六七八九十百千半\d]/u;
const unsettled =
  /更正|调整|记错|说错|改|换|不对|取消|另加|延期|提前|推迟|延后|退|减|补|折扣|消费|又花|作废|别算|不算|例外|加倍|重来|变了|少了|多了|撤|停用|不再|没了|重新/u;
const clock = (n: number) =>
  [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0')).join(':');

function solve({ op, left, right, unit }: Plan) {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right) || right <= 0 || left < 0) return;
  if (op === 'endTime') {
    if (left + right >= 1440) return;
    const answer = clock(left + right);
    return { answer, calculation: clock(left) + ' + ' + right + '分钟 = ' + answer };
  }
  const value = op === 'subtract' ? left - right : left * right;
  if (!unit || value < 0 || !Number.isSafeInteger(value) || !left) return;
  return {
    answer: value + unit,
    calculation: left + (op === 'subtract' ? ' − ' : ' × ') + right + ' = ' + value,
  };
}

// A proof can span unrelated non-numeric conversation. Only two complete,
// ordered premises are used. Additional competing facts, implicit corrections,
// ambiguous timing or clipped history invalidate the proof before delivery.
function planned<T extends Source>(text: string, rows: T[]) {
  const q = text.trim().replace(/[？?]$/u, '');
  if (!/多少|几|何时|什么时候/u.test(q) || blocked(q)) return;
  const history = rows.filter((r) => r.value.trim().replace(/[？?]$/u, '') !== q);
  const candidates = history.filter((r) => numberMarker.test(r.value)).sort((a, b) => a.at - b.at);
  if (candidates.length < 2) return;
  const evidence = candidates.slice(-2);
  const [a, b] = evidence;
  if (!Number.isSafeInteger(a.at) || !Number.isSafeInteger(b.at) || a.at >= b.at) return;
  const clean = (s: string) => s.trim().replace(/[。.]$/u, '');
  const lines: [string, string] = [clean(a.value), clean(b.value)];
  if (lines.some(blocked)) return;
  const plan = budgetPlan(q, lines) ?? durationPlan(q, lines) ?? scalingPlan(q, lines);
  if (!plan || !plan.anchors.length || plan.anchors.length > 2) return;
  if (
    history.some(
      (row) =>
        row !== a &&
        row !== b &&
        (plan.anchors.some((term) => row.value.includes(term)) ||
          (row.at >= a.at &&
            (row.at === a.at ||
              row.at === b.at ||
              unsettled.test(row.value) ||
              blocked(row.value)))),
    )
  )
    return;
  const solved = solve(plan);
  if (solved) return { ...solved, evidence, anchors: plan.anchors, includeSince: a.at };
}

// The host and renderer use one dispatcher. The renderer can show a formula
// only if the exact displayed sources independently reproduce the same answer.
export function calculateEvidence<T extends Source>(text: string, rows: T[]) {
  return (
    planned(text, rows) ??
    eventCalculation(text, rows) ??
    usageBalance(text, rows) ??
    quantityAnswer(text, rows) ??
    measurement(text, rows)
  );
}
