import { lengthOf, slotClock } from '../language/duration-plan.js';
import { wallTime } from '../language/elapsed-time.js';
import { exact, numeral, positiveInteger } from '../language/exact-number.js';

// An offset describes left minus right. Start at the question and walk
// backwards to the sole known reading. Every relation must be used exactly
// once. A branch, cycle, disconnected subject or mixed unit has no proof.
type Offset = { left: string; right: string; delta: number };

function solve(target: string, base: string, value: number, edges: Offset[], clock: boolean) {
  const seen = new Set<string>();
  const steps: number[] = [];
  while (target !== base) {
    if (seen.has(target)) return;
    seen.add(target);
    const next = edges.filter((e) => e.left === target || e.right === target);
    if (next.length !== 1) return;
    const edge = next[0];
    edges = edges.filter((e) => e !== edge);
    const forward = edge.left === target;
    steps.unshift(forward ? edge.delta : -edge.delta);
    target = forward ? edge.right : edge.left;
  }
  if (edges.length || steps.length < 2) return;
  let formula = clock ? wallTime(value) : String(value);
  for (const n of steps) {
    value += n;
    if (value < 0 || (clock && value >= 1440)) return;
    formula += (n > 0 ? ' + ' : ' − ') + Math.abs(n) + (clock ? '分钟' : '');
  }
  return formula + ' = ' + (clock ? wallTime(value) : value);
}

const name = '([\\p{Script=Han}A-Z]{1,8}?)';
const reading = exact(name + '(?:有|共有|一共有)' + numeral);
const compare = exact(name + '比' + name + '([多少])了?' + numeral);
const count = exact(
  name +
    '(?:有|共有|一共有)(?:多少|几)(盒|件|瓶|台|张|本|枚|支|个|块|袋|元|克|米|厘米)(\\p{Script=Han}{0,6})',
);

export function countOffsets(question: string, lines: string[]) {
  const query = count.exec(question.replace(/[？?]$/u, ''));
  if (
    !query ||
    /[或约没未不若]|大概|至少|至多|估计|可能|分别|总共|假如|超过|多于|少于/u.test(
      [question, ...lines].join('\n'),
    )
  )
    return;
  const [, target, unit, item] = query;
  const suffix = unit + item;
  const edges: Offset[] = [];
  let base;
  for (const line of lines) {
    const whole = line.replace(/[。.]$/u, '');
    if (!whole.endsWith(suffix)) return;
    const text = whole.slice(0, -suffix.length);
    const edge = compare.exec(text);
    if (edge) {
      const delta = positiveInteger(edge[4]);
      if (!delta) return;
      edges.push({ left: edge[1], right: edge[2], delta: edge[3] === '多' ? delta : -delta });
    } else {
      if (base || !(base = reading.exec(text))) return;
    }
  }
  const value = base && positiveInteger(base[2]);
  if (!base || !value) return;
  const formula = solve(target, base[1], value, edges, false);
  if (formula) return formula + unit;
}

const relation = exact(name + '比' + name + '([快慢])(.{1,14})');
const label = (s: string) => s.replace(/^我的/u, '').replace(/的钟$/u, '');

// Different devices can timestamp the same event. Bind the requested clock
// by name, and a competing timestamp only by an explicit event qualifier.
export function clockOffsets(question: string, lines: string[], instant: RegExp) {
  const query =
    /^(?:按|看|当时)?([\p{Script=Han}A-Z]{1,10}?)(?:是|为|显示|读数|应该是)?几点(?:几分)?[?？]?$/u.exec(
      question.split(/[，,]/u).at(-1)!,
    );
  if (
    !query ||
    /最早|最晚|多久|还要|大约|可能|假如|如果|也许|左右|估计|约|[未没不或若]|每天|每小时|原来|以前|调过|校准|误差|最多|至少|再过|提前|之后|之前|推迟/u.test(
      [question, ...lines].join('\n'),
    )
  )
    return;
  const edges: Offset[] = [];
  const readings: { prefix?: string; base: string; value: number }[] = [];
  for (const line of lines) {
    const [text, prefix, extra] = line
      .replace(/[。.]$/u, '')
      .split(/[，,]/u)
      .reverse();
    if (extra !== undefined || (prefix && /[快慢比\d点分]/u.test(prefix))) return;
    const edge = relation.exec(text);
    if (!edge) {
      const stamp = instant.exec(text);
      if (!stamp) return;
      const value = slotClock(stamp[2]);
      if (value === undefined) return;
      readings.push({ prefix, base: label(stamp[1]), value });
      continue;
    }
    const left = label(edge[1]),
      right = label(edge[2]),
      n = lengthOf(edge[4]);
    if (!left || !right || !n || n >= 1440) return;
    edges.push({ left, right, delta: edge[3] === '快' ? n : -n });
  }
  if (!readings.length || readings.some((r) => r.base !== readings[0].base)) return;
  const relevant =
    readings.length === 1
      ? readings
      : readings.filter(
          ({ prefix }) =>
            prefix &&
            [...prefix.matchAll(/(?=(\p{Script=Han}{4}))/gu)].some(
              (m) =>
                question.includes(m[1]) &&
                readings.filter((r) => r.prefix?.includes(m[1])).length === 1,
            ),
        );
  if (relevant.length !== 1) return;
  return solve(label(query[1]), relevant[0].base, relevant[0].value, edges, true);
}
