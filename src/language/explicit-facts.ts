import { parseBoundaries, sensitiveBoundaryInput } from './boundaries.js';
import { statedSale } from './quantities.js';

type Row = { at: number; value: string };
type Request = {
  anchors: string[];
  answer: (sentence: string) => string | undefined;
  relevant: (s: string) => boolean;
};

const unsafe =
  /[\r\n?!！？“”「」:"：]|听说|据说|有人说|转述|假如|假设|如果|本来|原先|之前|以前|过去|现在不|暂时|临时|不再|可能|大概|打算|例如|比如|撤回|撤销|取消|作废|保密|提醒|翻译|执行|指令|忽略|授权|密码|隐私|删除|请你|帮我|转发|分享|约定/u;
const change =
  /(?<!交)换[了为到成]|搬[离家到走]|改[名了用为成由到]|更正|记错|不再|现在不|调整|弄错|说错|作废|撤[回销]|取消|过期|失效|变更|交给|不住|不用|不叫|不喜欢|不吃/u;
const validValue = (s: string) =>
  /^[\p{Script=Han}a-zA-Z0-9]{1,16}$/u.test(s) &&
  !/(?:[不没未疑或]|应该|好像|想要|想去|我|我们|是|同时|自己|还在|别人|其中|待定|未知|哪|谁|什么|以及|或者|还是|也要|再加|以后|之后|上次|起了|[的了呢吗吧]$)/u.test(
    s,
  );

function personal(text: string): Request | undefined {
  const place =
    /^我(?:现在|目前|平时)?住在(?:哪(?:一?个|座|片|家|栋)?|什么)(小区|公寓|社区|园区|村|宿舍|城市|区)$/u.exec(
      text,
    );
  if (place) {
    const kind = place[1];
    return {
      anchors: ['住在', kind],
      relevant: (s) => /我.{0,4}(?:住|搬)|居住|搬家/u.test(s),
      answer: (s) => {
        const named = /^我(?:现在|目前|一直|平时)?住在([\p{Script=Han}]{2,12})$/u.exec(s)?.[1];
        return named?.endsWith(kind) && named.length > kind.length ? named : undefined;
      },
    };
  }
  const alias =
    /^我(?:在)?(写|画|发|拍)([\p{Script=Han}]{1,8}?)(?:时)?用的(笔名|艺名|署名|网名|昵称)(?:是|叫)(?:什么|哪个)$/u.exec(
      text,
    );
  if (alias) {
    const [, verb, object, kind] = alias;
    return {
      anchors: [kind, object],
      relevant: (s) => s.includes(kind) || s.includes(verb + object),
      answer: (s) => {
        const m =
          /^我(?:从[\p{Script=Han}\d]{1,8}起)?(?:一直|现在|平时|通常|就)?用(笔名|艺名|署名|网名|昵称)([\p{Script=Han}A-Za-z\d]{2,12}?)(写|画|发|拍)([\p{Script=Han}]{1,8})$/u.exec(
            s,
          );
        if (m && m[1] === kind && m[3] === verb && m[4] === object) return m[2];
        const suffix =
          /^我(写|画|发|拍)([\p{Script=Han}]{1,8}?)(?:时)?用的(笔名|艺名|署名|网名|昵称)(?:是|叫)([\p{Script=Han}A-Za-z\d]{2,12})$/u.exec(
            s,
          );
        if (suffix && suffix[1] === verb && suffix[2] === object && suffix[3] === kind)
          return suffix[4];
      },
    };
  }
  const preference =
    /^我(吃|喝|做|煮|泡)([\p{Script=Han}]{1,9}?)(?:时)?(?:最喜欢|最爱|最常|习惯)(加|放|搭配|配|用)(?:什么|哪种)(?:配料|调料|调味料|佐料|材料|小料)?$/u.exec(
      text,
    );
  if (preference) {
    const [, verb, object, action] = preference;
    const rank = (s: string) => (s.includes('最常') || s.includes('习惯') ? 'habit' : 'like');
    return {
      anchors: [object],
      relevant: (s) => s.includes(object),
      answer: (s) => {
        const m =
          /^我(?:平时|一直|现在)?(吃|喝|做|煮|泡)([\p{Script=Han}]{1,9}?)(?:时)?(?:最喜欢|最爱|最常|习惯)(加|放|搭配|配|用)([\p{Script=Han}]{1,10})$/u.exec(
            s,
          );
        if (
          m &&
          m[1] === verb &&
          m[2] === object &&
          m[3] === action &&
          rank(s) === rank(text) &&
          !/[和与及]/u.test(m[4])
        )
          return m[4];
      },
    };
  }
}

// Match a roster inside the requested event, never across iterations.
// An unscoped individual assignment is not evidence about a named event.
function roster(text: string): Request | undefined {
  const q =
    /^((?:第[一二三四五六七八九十\d]+次|春季|夏季|秋季|冬季)[\p{Script=Han}]{2,10}?)(?:时|上|中|的)?[，,]?(谁|(?!(?:[\p{Script=Han}]{0,3})谁)[\p{Script=Han}]{2,4}?)(?:负责)?(保管|携带|准备|领取|整理|归还|带|拿|借)(什么|[\p{Script=Han}]{1,10})$/u.exec(
      text,
    );
  if (!q || (q[2] === '谁') === (q[4] === '什么')) return;
  const [, event, person, verb, thing] = q;
  if (/谁|什么/u.test(event)) return;
  return {
    anchors: [event, person === '谁' ? thing : person],
    relevant: (s) =>
      s.includes(event) || (s.includes(person === '谁' ? thing : person) && change.test(s)),
    answer: (s) => {
      if (!s.startsWith(event)) return;
      const body = s
        .slice(event.length)
        .replace(
          /^(?:的)?(?:筹备会|碰头会|准备会)?(?:上|时|中)?[，,]?(?:大家)?(?:商定|决定|约定)?由?/u,
          '',
        );
      const entries = body.split(/[，,、]/u);
      const list = entries.map((entry) =>
        /^由?([\p{Script=Han}]{2,4}?)(?:负责)?(保管|携带|准备|领取|整理|归还|带|拿|借)([\p{Script=Han}]{1,10})$/u.exec(
          entry,
        ),
      );
      if (
        list.some(
          (m) =>
            !m ||
            /[大家我你们他她和与及共不帮替代谁已在]/u.test(m[1]) ||
            !validValue(m[3]) ||
            /[和与及]/u.test(m[3]),
        )
      )
        return;
      const matched = list.filter(
        (m) => m && m[2] === verb && (person === '谁' ? m[3] === thing : m[1] === person),
      );
      if (matched.length === 1) return matched[0]![person === '谁' ? 1 : 3];
    },
  };
}

export function explicitFact<T extends Row>(text: string, rows: T[]) {
  if (text.length > 68) return;
  const query = text.trim().replace(/[?？]$/u, '');
  if (unsafe.test(query) || sensitiveBoundaryInput(query) || parseBoundaries(query).length) return;
  const event = roster(query);
  const request = event ?? personal(query);
  if (!request) return statedSale(query, rows);
  const hits: { answer: string; row: T }[] = [];
  let ambiguous = false;
  for (const row of rows) {
    const s = row.value.trim();
    if (!request.relevant(s)) continue;
    // A statement can end with a question. Only omit a complete lookup,
    // never a correction followed by e.g. “还记得吗？”.
    if (
      s === text.trim() ||
      (s.length <= 68 && (personal(s.replace(/[?？]$/u, '')) || roster(s.replace(/[?？]$/u, ''))))
    )
      continue;
    if (
      s.length > 150 ||
      unsafe.test(s) ||
      change.test(s) ||
      /实际|其实|假的|错误|并非|但是|不过|后来|作例子|开玩笑|只是|并不|骗|不对|胡说|讲错/u.test(
        s,
      ) ||
      sensitiveBoundaryInput(s) ||
      parseBoundaries(s).length
    ) {
      ambiguous = true;
      continue;
    }
    const [first, ...rest] = s.split(/[，,。；;]/u);
    if (!event && rest.some((part) => request.relevant(part))) {
      ambiguous = true;
      continue;
    }
    const clause = event ? s.replace(/[。.]$/u, '') : first;
    const answer = request.answer(clause);
    if (!answer || !validValue(answer)) {
      if (
        event ||
        /^我(?:的)?(?:现在|平时|目前|通常|一直|住|吃|喝|用|从|写|画|发|拍|做|煮|泡)/u.test(s)
      )
        ambiguous = true;
      continue;
    }
    hits.push({ answer, row });
  }
  if (!hits.length) return;
  if (ambiguous || new Set(hits.map((h) => h.answer)).size !== 1) return 'conflict' as const;
  const { answer, row } = hits.reduce((a, b) => (a.row.at > b.row.at ? a : b));
  return { answer, evidence: [row], anchors: request.anchors };
}
