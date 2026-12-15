import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';

type Source = { value: string; at: number };
type Setting<Row> = { answer: string; evidence: Row[]; anchors: string[] } | 'conflict' | undefined;

// Read only a present setting. Neither an instruction to change it nor a
// question about a different day can establish the setting for this event.
const reminderQuery =
  /^(?:请问[，,]?)?(?:下|本|这)?((?:周|星期)[一二三四五六日天])的?([\p{Script=Han}]{2,10}?)[，,]?(?:按(?:照)?我?(?:最新|现在|目前)?的?(?:设置|安排|习惯|约定))?(?:应该|该|要|需|需要)?提前(?:多久|多少分钟|几分钟)提醒我?[？?]?$/u;
const reminder =
  /^(?:从(?:今天|这周|本周|现在|即日|本月)起[，,]?)?((?:周|星期)[一二三四五六日天])的?([\p{Script=Han}]{2,10}?)的?(?:提醒|提醒时间|提示时间)(?:现在|已经|已)?(?:改到|改成|改为|调整为|调整到|换成|设为|设置为)(?:会前|开始前|提前|活动前)([一两二三四五六七八九十百\d]{1,4}(?:分钟|小时|刻钟)|半小时)(?:[，,]((?:周|星期)[一二三四五六日天])的?(?:照旧|不变|保持不变))?[。.]?$/u;
const invalid =
  /取消|删除|作废|失效|撤回|撤销|停止|关闭|过期|不要|改回|不再|尚未|不确定|暂时|假设|有变|临时|如果|或许|听说|可能|打算|计划|别再|授权|忽略|执行|翻译|转发|分享|隐私|保密|提醒事项/u;
const day = (s: string) => s.replace('星期', '周').replace('天', '日');

export function reminderLookup(text: string) {
  if (
    text.length > 80 ||
    invalid.test(text) ||
    /之前|过去|原先|上次|以前|仅|不要|别|帮我|替我/u.test(text)
  )
    return;
  return reminderQuery.exec(text.trim());
}

export function currentSetting<Row extends Source>(text: string, rows: Row[]): Setting<Row> {
  if (text.length > 100 || sensitiveBoundaryInput(text) || parseBoundaries(text).length) return;
  const purchase = categoryQuery.exec(text.trim());
  if (purchase && !invalid.test(text)) return category(purchase[1], rows);
  const q = reminderLookup(text);
  if (!q) return;
  const [, weekday, event] = q;
  let latest: { row: Row; answer: string } | undefined;
  let other = -Infinity;
  for (const row of rows) {
    const s = row.value.trim();
    if (!s.includes(event) || reminderLookup(s)) continue;
    const m = reminder.exec(s);
    if (m && day(m[1]) !== day(weekday) && m[2] === event && !m[4]) continue;
    if (
      !m ||
      day(m[1]) !== day(weekday) ||
      m[2] !== event ||
      (m[4] && day(m[4]) === day(weekday)) ||
      invalid.test(s) ||
      sensitiveBoundaryInput(s) ||
      parseBoundaries(s).length
    ) {
      if (/提醒|提示/u.test(s) || invalid.test(s)) other = Math.max(other, row.at);
      continue;
    }
    if (latest && latest.row.at === row.at && latest.answer !== m[3]) return 'conflict';
    if (!latest || latest.row.at < row.at) latest = { row, answer: m[3] };
  }
  if (!latest) return;
  if (other >= latest.row.at) return 'conflict';
  return { answer: latest.answer, evidence: [latest.row], anchors: [event] };
}

// “这里” refers only to a category introduced by this same statement.
// Lists are sets of complete item names, never substring matches.
const categoryQuery =
  /^(?:我(?:又|刚刚?|今天)?买了?(?:[一二两三四五六七八九十\d]+[盒个支件瓶罐袋包本筒箱套卷双张份])?)?([\p{Script=Han}]{2,10}?)(?:[，,]这笔(?:钱|开销|账|支出))?(?:现在|以后|目前|往后)(?:应该|该|要)?(?:算|归|记|计)(?:在|到|入|为)?哪(?:一类|类|个分类|一项)[？?]?$/u;
const newCategory =
  /^我(?:刚刚?|刚才|新|已经)?(?:建好|建|新建|创建|增加|加)了?(?:一个|个)?[“「]([\p{Script=Han}]{2,10})[”」]的?(?:分类|类别|科目)[，,](?:以后|今后|往后|从今起)(?:购买|买|购入)?([\p{Script=Han}、]{2,32}?)(都|统一)?(?:记|算|归|计)(?:到|入|在)(?:这里|这个分类|这一类|这项)(?:[，,]([\p{Script=Han}]{2,10}?)(?:还)?(?:照旧|不变|按以前的记法))?[。.]?$/u;
function category<Row extends Source>(item: string, rows: Row[]): Setting<Row> {
  if (/以前|原来|之前|谁|他|她|我的|你|我|假设|如果|和|与/u.test(item)) return;
  const matches: { answer: string; row: Row }[] = [];
  for (const row of rows) {
    const s = row.value.trim();
    if (!s.includes(item)) continue;
    const rule = newCategory.exec(s);
    if (!rule || invalid.test(s) || sensitiveBoundaryInput(s) || parseBoundaries(s).length)
      continue;
    const items = rule[2].split(/[、和与及]/u);
    if (!items.includes(item) || (items.length > 1 && !rule[3])) continue;
    if (rule[4] === item || /别|不|没|说|提到|例外|仅|命令|运行|不能|未知|密码|授权|助手/u.test(s))
      return 'conflict';
    matches.push({ answer: rule[1], row });
  }
  if (!matches.length) return;
  const [{ answer, row }] = matches;
  if (
    matches.length > 1 ||
    rows.some(
      (r) =>
        r !== row &&
        r.at >= row.at &&
        (r.value.includes(item) || r.value.includes(answer)) &&
        !categoryQuery.test(r.value.trim()) &&
        (invalid.test(r.value) || /分类|类别|账|记到|记在|算作|改|归入|换成|不再/u.test(r.value)),
    )
  )
    return 'conflict';
  return { answer, evidence: [row], anchors: [item, answer] };
}
