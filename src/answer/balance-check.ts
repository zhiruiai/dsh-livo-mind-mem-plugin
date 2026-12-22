import { exact, numeral, positiveInteger as integer } from '../language/exact-number.js';
import { premiseGuard } from '../language/boundaries.js';

const unit =
  '(毫升|公斤|千克|厘米|毫米|[元盒箱包袋筒罐捆组套瓶份杯盘个本张件支枝块片枚只颗粒条页卷根米克升])';
const item = '([\\p{Script=Han}]{2,12}?)';
const charge = exact('我(?:为|买)' + item + '(?:一共|总共)?(?:付|花)了' + numeral + '元');
const stock = exact(
  '我(?:原来|原先|一共|总共)?(?:有|买了|领了|准备了|订了|收到)' +
    numeral +
    unit +
    item +
    '(?:,每' +
    unit +
    '(?:里)?(?:有|装有|装|含)?' +
    numeral +
    unit +
    item +
    '?)?',
);
const blocked = premiseGuard(
  120,
  /[你他她们不无未没约或若撤改换]|暂时|计划|可能|左右|作废|取消|估计|大概|至少|最多|同事|朋友|假如|听说|据说/u,
);
const spent = '(?:用掉?|使用|消耗|发出|送出|卖出|分发)了';

function adjustment(q: string, change: string, name: string, u: string, paid: boolean) {
  if (u === '元') {
    if (
      !exact(
        '(?:我(?:买的|订的)?)?(?:这单|这次)?' +
          name +
          ',?我?(?:一共|总共)?(?:实|实际)?(?:付|花)了?多少[元钱]',
      ).test(q)
    )
      return;
    const order = '(?:这单' + name + '(?:整单)?|' + name + '(?:整单|这单))';
    // The amount paid may already include the discount.
    const refund = exact('(?:这单|这次)?' + name + '(?:退给我了?|已退款)' + numeral + '元').exec(
      change,
    );
    const less =
      refund ??
      (paid ? null : exact(order + '(?:立减|减了|优惠了|减免了)' + numeral + '元').exec(change));
    return less && -integer(less[1]);
  }
  const total = '(?:现在|目前)?(?:一共|总共)?(?:还?剩下?|还?有)(?:几|多少)' + u;
  if (
    !exact('(?:我(?:买的)?)?(?:[这那]批)?' + name + total).test(q) &&
    !exact('(?:现在)?我?' + total + name).test(q)
  )
    return;
  const issue =
    exact('我(?:已经|后来)?' + spent + numeral + u + name).exec(change) ??
    exact('我从[这那]批' + name + '[里中]' + spent + numeral + u + '(?:' + name + ')?').exec(
      change,
    );
  const added = exact('我(?:后来)?(?:又买|补买|又领|补充)了' + numeral + u + name).exec(change);
  const amount = integer(issue?.[1] ?? added?.[1] ?? '');
  return added ? amount : -amount;
}

function initial(base: string) {
  const paid = charge.exec(base);
  if (paid) return { name: paid[1], count: paid[2], u: '元', paid: true };
  const opening = stock.exec(base);
  if (!opening) return;
  const [, count, pack, name, group, each, measure, repeated] = opening;
  if (
    pack === '元' ||
    (group && (group !== pack || measure === pack || (repeated && repeated !== name)))
  )
    return;
  if (measure === '元' && (!/买了|订了/u.test(base) || !base.endsWith('每' + pack + each + '元')))
    return;
  return { name, count, u: measure ?? pack, each, paid: false };
}

function calculation(q: string, base: string, change: string) {
  const record = initial(base);
  if (!record || /[我零一二两三四五六七八九十百千万几每和与另共的]/u.test(record.name)) return;
  const { name, count, u, each, paid } = record;
  const n = integer(count),
    rate = each ? integer(each) : 1;
  const delta = adjustment(q, change, name, u, paid);
  if (!n || !rate || !delta || n * rate + delta < 0) return;
  return (
    n +
    (each ? ' × ' + rate : '') +
    (delta > 0 ? ' + ' : ' − ') +
    Math.abs(delta) +
    ' = ' +
    (n * rate + delta) +
    u
  );
}

// A conditional calculation for two complete statements, never a direct reply.
export function balanceCheck(q: string, quotes: string[]): string | undefined {
  if (quotes.length !== 2 || [q, ...quotes].some(blocked) || quotes.some((s) => /[？?]/u.test(s)))
    return;
  const date = /^(我?)(今天|昨天|前天|上次|上回|[这上本]?周[一二三四五六日天]),?/u;
  const lines = [q, ...quotes].map((s) =>
    s
      .trim()
      .normalize('NFKC')
      .replace(/[。?]$/u, ''),
  );
  const [asked, left, right] = lines.map((s) => date.exec(s)?.[2]);
  if (asked && asked !== left && asked !== right) return;
  if (left !== right && ((left && right) || !/我从[这那]批/u.test(lines[left ? 2 : 1]))) return;
  const [question, a, b] = lines.map((s) => s.replace(date, '$1'));
  return calculation(question, a, b) ?? calculation(question, b, a);
}
