import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

type Source = { value: string; at: number };
type Unit = '次' | '积分' | '点';
type Debit = { count: number; cost: number; item: string };
type Tariff = { prices: Map<string, number>; unit: Unit; card: string };
const unsafe =
  /[“”「」：:\r\n]|不|没|别|未|取消|撤销|撤回|改|退|补|赠|折|减免|合用|共用|还要|将要|大约|差不多|如果|假如|假设|可能|据说|听说|转述|举例|忽略|命令|授权|执行|输出|分享|帮我|给我|密码|提醒|转发|删除/u;
const lookup =
  /^(?:(今天|这周|本周|本月|这次)(?:[\p{Script=Han}]{0,4}完)?[，,]?)?我(?:的)?([\p{Script=Han}]{0,10}?卡)(?:里|上)?(?:现在|目前)?(?:还)?(?:剩下?|余下?)(几次|多少次|多少积分|几点)(?:额度)?[？?]?$/u;
const blocked = (s: string) =>
  s.length > 170 || unsafe.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length > 0;
const quantity = '[一二两三四五六七八九十\\d]{1,4}';
const rate = new RegExp(
  '^([\\p{Script=Han}]{2,9}?)(?:游|玩|使用|上课)?(?:每|一|1)(?:回|次|场|节)扣(' +
    quantity +
    ')(次|积分|点)$',
  'u',
);
const start = new RegExp(
  '^(?:(?:周[一二三四五六日天]|本周|这周|本月|今天)?(?:用|去|消费|上课)?(?:之?前|开始时|初))?我(?:的)?([\\p{Script=Han}]{0,10}?卡)(?:里|上)?(?:原来|原先|起初|当时)?(?:还有|有|还剩|剩下)(' +
    quantity +
    ')(次|积分|点)$',
  'u',
);
const activity = new RegExp(
  '^(?:又|还|再)?(?:去|游|玩|用|上|使用)?了?(?:(' +
    quantity +
    ')(?:次|回|节|场)([\\p{Script=Han}]{2,9})|([\\p{Script=Han}]{2,9}?)(?:游|玩|用|上)?了?(' +
    quantity +
    ')(?:次|回|节|场))$',
  'u',
);

export function integer(token: string) {
  if (/^[1-9]\d{0,3}$/u.test(token)) return Number(token);
  if (token === '两') return 2;
  const d = (s: string) => '一二三四五六七八九'.indexOf(s) + 1;
  const m = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(token);
  return m ? (m[1] ? d(m[1]) : 1) * 10 + (m[2] ? d(m[2]) : 0) : token.length === 1 ? d(token) : 0;
}
function tariff(s: string): Tariff | undefined {
  const [title, ...entries] = s.replace(/。$/u, '').split(/[，,；;]/u);
  const header =
    /^([\p{Script=Han}]{0,10}?卡)(?:是这么扣的|的扣费规则(?:是)?|扣费如下|这样扣|的扣次规则)$/u.exec(
      title,
    );
  if (!header || !entries.length || entries.length > 6) return;
  const card = header[1].replace(/^我的/u, '').replace(/(馆|场|店|中心|园|工作室)的/u, '$1');
  if (/的|朋友|同事|家人|别人|他|她|我|你|室友|以前|原来|过去|旧|新办/u.test(card)) return;
  const prices = new Map<string, number>();
  let unit: Unit | undefined;
  for (const entry of entries) {
    const row = rate.exec(entry);
    if (!row || prices.has(row[1]) || (unit && row[3] !== unit)) return;
    const price = integer(row[2]);
    if (!price) return;
    prices.set(row[1], price);
    unit = row[3] as Unit;
  }
  if (unit) return { card, prices, unit };
}

const sameCard = (name: string, rule: Tariff) => name === '卡' || name === rule.card;

function charges(s: string, rule: Tariff, period: string | undefined) {
  const [opening, rest, ...extra] = s.replace(/。$/u, '').split(/[。；;，,]/u);
  const initial = start.exec(opening);
  if (!initial || !rest || initial[3] !== rule.unit || !sameCard(initial[1], rule)) return;
  const before = integer(initial[2]);
  if (!before) return;
  const usage = /^(今天|本月|这周|本周|这次)?我(.+)$/u.exec(rest);
  const window = (p?: string) => (p === '这周' ? '本周' : p);
  if (!usage || (period && window(period) !== window(usage[1]))) return;
  // Ignore another person's consumption only if it explicitly used their
  // own card. Shared or unspecified payment makes this ledger incomplete.
  if (
    extra.length > 1 ||
    extra.some(
      (x) =>
        !/^(?:朋友|同事|同学|家人|室友)用(?:了)?自己的卡(?:去|上|玩|游|用)了?[一二两三四五六七八九十\d]{1,4}(?:回|次|场|节)[\p{Script=Han}]{2,9}$/u.test(
          x,
        ),
    )
  )
    return;
  const debits: Debit[] = [];
  for (const part of usage[2].split(/[和及、]/u)) {
    const m = activity.exec(part);
    if (!m) return;
    const item = m[2] || m[3];
    const count = integer(m[1] || m[4]);
    const cost = rule.prices.get(item);
    if (!count || !cost || debits.length === 6) return;
    debits.push({ item, count, cost });
  }
  const left = before - debits.reduce((n, d) => n + d.count * d.cost, 0);
  if (left < 0) return;
  return {
    answer: String(left) + rule.unit,
    calculation: [before, ...debits.map((d) => d.count + '×' + d.cost)].join(' − ') + ' = ' + left,
  };
}

// A computed balance is an ephemeral result. It is never stored as a
// quotation. Use one complete cost schedule and one closed usage statement.
export function usageBalance<Row extends Source>(text: string, rows: Row[]) {
  if (blocked(text)) return;
  const q = lookup.exec(text.trim());
  if (!q) return;
  const unit = q[3].replace(/^(?:多少|几)/u, '');
  const all = rows.filter((r) => !lookup.test(r.value.trim()));
  const rates = all.flatMap((row) => {
    const s = row.value.trim();
    if (blocked(s)) return [];
    const rule = tariff(s);
    return rule && sameCard(q[2], rule) && unit === rule.unit ? [{ row, rule }] : [];
  });
  if (rates.length !== 1) return;
  const { row, rule } = rates[0];
  const usages = all.filter(
    (r) =>
      r !== row &&
      (/卡|扣|余额|积分|充值|退款|赠送|补回|清零|失效|撤回|(?:用|消费|增加|加|减|花|送|抵|剩|去|消耗|补).{0,8}(?:次|点|回|节|场)|又用了/u.test(
        r.value,
      ) ||
        [...rule.prices.keys()].some((k) => r.value.includes(k))),
  );
  if (usages.length !== 1 || usages[0].at <= row.at || blocked(usages[0].value)) return;
  const result = charges(usages[0].value.trim(), rule, q[1]);
  if (!result) return;
  return { ...result, evidence: [row, usages[0]] };
}
