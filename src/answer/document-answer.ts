import type { AnswerContext, GroundedCandidate } from './types.js';
import { contentWords } from '../language/chinese.js';
import { personalRecord } from '../language/personal-record.js';

// Only read explicit fields of retrieved, user-owned documents. An ordinary
// sentence, a behavior instruction, or a clipped quotation is not a record.
const note = /^我的(?:笔记|备忘录|日志)《([^《》\n]{1,100})》[：:]\s*([^\n]{1,1200})$/u;
const sensitive = /密码|口令|验证码|密钥|令牌|凭证|身份证号|银行卡号|secret|password|api.?key/iu;
const unreliable =
  /已作废|取消|已过期|草案待定|不确定|记错|更正为|修正为|改为|改成|原本|曾用|不是|并非|仅限|仅在|如果|暂定/u;
const labelTerms = new Set(
  '标题 题名 书名 名字 名称 全称 文件 文件名 关键词 关键字 材料 清单 要点 分别 包括 列出 哪些 哪几 记录 笔记 日志 日历 关于 当时 里面 写下 写的 那份 那个 其中 视频 媒体 请问 完整 最后'.split(
    ' ',
  ),
);
const listFields = /关键词|关键字|要点|材料清单|物料清单/gu;
const normalizeField = (label: string) => (label === '关键字' ? '关键词' : label);
const titleRequest =
  /标题|题名|书名|文件名|文件名称|什么文件|哪份文件|哪一份文件|哪家媒体|哪个媒体|什么媒体/u;
const quoted = '“([^“”]{1,80})”|「([^「」]{1,80})」|《([^《》]{1,80})》';
const titleValue = new RegExp(
  '(?:标题|题名|书名|文件名|文件名称)(?:标|命名|取名|定名|写)?(?:为|是|叫|叫作|：|:)\\s*(?:' +
    quoted +
    ')',
  'gu',
);
const fileValue = /《([^《》]{1,70})》\s*(PDF|DOCX?|XLSX?|PPTX?|CSV|TXT)(?![A-Za-z])/giu;
const mediaValue = new RegExp('(?:' + quoted + ')\\s*(?:的)?(?:媒体|记者|编辑部)', 'gu');

function readRecord(source: string): { title: string; body: string } | null {
  if (typeof source !== 'string' || sensitive.test(source)) return null;
  const calendar = personalRecord(source);
  if (calendar) return calendar;
  const parsed = note.exec(source);
  return parsed && { title: parsed[1], body: parsed[2] };
}

function sourcesOf(data: AnswerContext): string[] {
  if (data.tentative) {
    const evidence = data.evidence;
    return Array.isArray(evidence) &&
      evidence.length <= 2 &&
      evidence.every((e) => typeof e?.id === 'string' && e.id && typeof e.quote === 'string')
      ? evidence.flatMap((e) => (typeof e.quote === 'string' ? [e.quote] : []))
      : [];
  }
  if (typeof data.memory === 'string') return [data.memory];
  if (data.items?.length !== 1) return [];
  const [item] = data.items;
  if (item?.action !== 'explicit' || item.kind !== 'episode' || !item.evidence?.some((e) => e.id))
    return [];
  return [item.value];
}

function listValue(value: string): string[] {
  const clean = value.trim().replace(/[。.]$/u, '');
  const terms = clean.split(/[、，,]/u);
  if (
    terms.length < 2 ||
    terms.length > 8 ||
    !terms.every((s) => /^[\p{L}\p{N}·+ /-]{1,18}$/u.test(s.trim()))
  )
    return [];
  return [clean];
}

function extract(
  question: string,
  record: { title: string; body: string },
  field?: string,
): string[] {
  if (field) {
    const labels = field === '关键词' ? '(?:关键词|关键字)' : field;
    const values = [];
    if (new RegExp(labels + '$', 'u').test(record.title)) values.push(...listValue(record.body));
    for (const m of record.body.matchAll(
      new RegExp(labels + '(?:包括|分别是|是|为|[：:])\\s*([^。；;\\n]{1,100})', 'gu'),
    ))
      values.push(...listValue(m[1]));
    return values;
  }
  if (/媒体/u.test(question))
    return [...(record.title + '。' + record.body).matchAll(mediaValue)].map(
      (m) => m[1] ?? m[2] ?? m[3],
    );
  if (/文件/u.test(question)) {
    const names = [...record.body.matchAll(fileValue)].map((m) => m[0]);
    if (names.length) return names;
  }
  return [...record.body.matchAll(titleValue)]
    .filter((m) => {
      if (/文件/u.test(question)) return m[0].startsWith('文件');
      if (/书名/u.test(question)) return m[0].startsWith('书名');
      return /^(?:标题|题名)/u.test(m[0]);
    })
    .map((m) => m[1] ?? m[2] ?? m[3]);
}

export function documentFieldAnswer(
  question: string,
  data: AnswerContext,
): GroundedCandidate | null {
  if (
    !/什么|哪些|哪几|哪[家个份]|哪一份|叫啥|叫什么|请列出/u.test(question) ||
    !data ||
    /意思|含义|象征|如何理解|举例|出自|是谁|谁写|几个字|字数|多少|(?:能否|可以|请)(?:帮我)?(?:修改|润色|改写|翻译|转发|发送)/u.test(
      question,
    ) ||
    /[\r\n]|为什么|为何|怎么|如何|是否|是不是|有没有|分别.{0,5}(?:以及|和)|(?:告诉|发给|通知|转发)他|如果|假设|之前|以前|最初|昨天|去年|上周|\d+[年月日]|除了|分别是谁/u.test(
      question,
    ) ||
    sensitive.test(question)
  )
    return null;
  const fields = [
    ...new Set(Array.from(question.matchAll(listFields), (m) => normalizeField(m[0]))),
  ];
  if (
    fields.length > 1 ||
    (fields.length && titleRequest.test(question)) ||
    (!fields.length && !titleRequest.test(question))
  )
    return null;
  const topics = contentWords(question).filter(
    (word) =>
      !labelTerms.has(word) &&
      !/^(?:哪|什么|几[个项种]|[一二三四五六七八九十]+[个项种])/u.test(word),
  );
  const values = new Set<string>();
  for (const source of sourcesOf(data)) {
    const record = readRecord(source);
    if (!record || !topics.some((word) => (record.title + record.body).includes(word))) continue;
    const matches = extract(question, record, fields[0]);
    if (matches.length && unreliable.test(record.title + record.body)) return null;
    for (const v of matches) values.add(v);
  }
  if (values.size !== 1) return null;
  const [value] = values;
  const count = question.match(/([二两三四五六七八2-8])[个项种条](?:关键[词字]|要点|材料|物料)/u);
  if (fields.length && count) {
    const n =
      Number(count[1]) || { 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8 }[count[1]];
    if (n !== value.split(/[、，,]/u).length) return null;
  }
  const answer = /[。！？.!?]$/u.test(value) ? value : value + '。';
  return {
    kind: 'document_field',
    certainty: 'direct',
    key: null,
    value,
    answer,
    obsolete: [],
    mayReplace: ['explicit_document_field'],
  };
}
