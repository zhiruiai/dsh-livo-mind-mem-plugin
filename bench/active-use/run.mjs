import assert from 'node:assert/strict';
import { apply, name } from '../../lib/harness/plugin.js';

// Task, first preference, replacement, same intent in other words, different task, one-off override.
const cases = [
  ['初始化前端项目', '用 pnpm', '用 Yarn', '给我搭个前端工程的空架子。', '检查前端项目的许可证', '用 npm'],
  ['写单元测试', '用 Vitest', '用 Jest', '帮我给这个函数补几个单测。', '解释单元测试的用途', '用 Mocha'],
  ['写提交说明', '用英文', '用中文', '帮我拟一条这次改动的提交信息。', '看看这次提交改了什么', '用日文'],
  ['导出报表', '用 CSV', '用 XLSX', '把这份报表存成文件给我。', '核对报表里的金额', '用 PDF'],
  ['画流程图', '用 Mermaid', '用 Graphviz', '把注册流程画出来给我。', '解读这张流程图', '用 PlantUML'],
  ['整理会议纪要', '先列待办', '先列结论', '请把开会的内容归纳成纪要。', '预订会议室', '按发言顺序写'],
  ['写发布公告', '突出兼容性', '突出性能', '替我起草这次发版的公告。', '翻译这篇发布公告的标题', '只写修复项'],
  ['压缩图片', '输出 WebP', '输出 AVIF', '请把这几张图片的体积缩小。', '统计图片数量', '输出 JPEG'],
  ['整理下载目录', '按月份归档', '按类型归档', '请帮我归整下载文件夹。', '计算下载目录总大小', '按项目归档'],
  ['审查代码', '先查内存泄漏', '先查并发问题', '帮我做一轮代码评审。', '统计代码行数', '只检查命名'],
];

// Exercise the plugin's two admission hooks. No model, in-process vector mock or host profile.
async function probe(history, query, otherWorkspace) {
  const hooks = new Map();
  const cleanup = [];
  const ctx = {
    get() {},
    inject() {},
    effect: init => cleanup.push(init()),
    on: (key, fn) => hooks.set(key, fn),
  };
  try {
    await apply(ctx, {
      dbPath: ':memory:', userId: 'synthetic', captureEpisodes: 'conversation',
      mind: true, reasoner: false, evidenceSelector: false,
    });
    assert(hooks.has('session/event'));
    for (const [i, text] of [...history, query].entries()) {
      const writing = i < history.length;
      const cwd = !writing && otherWorkspace ? 'other' : 'desk';
      const id = String(i + 1);
      const session = { id, header: { id, cwd } };
      const user = { id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] };
      const step = await hooks.get('agent/pre-step')({
        agent: { session }, signal: new AbortController().signal,
        modelSelection: { provider: 'offline', model: 'offline' },
      }, async () => ({ kind: 'enter', messages: [user] }));
      assert.equal(step.kind, 'enter');
      if (!writing) return step.messages.filter(m => m.source.kind === name)
        .flatMap(m => m.content.map(c => c.text)).join('\n');
      hooks.get('session/event')(session, {
        type: 'user/message', time: Date.UTC(2025, 0, 1, 0, i), data: user,
      });
    }
  } finally {
    for (const dispose of cleanup.reverse()) dispose();
  }
}

const rows = [];
const norm = s => s.toLowerCase().replace(/\s+/gu, '');
for (const [task, first, second, paraphrase, unrelated, override] of cases) {
  const original = `我${task}时更喜欢${first}。`;
  const changed = `我${task}时现在更喜欢${second}。`;
  const withdrawn = `我${task}时不再有固定偏好了。`;
  const ask = `请帮我${task}。`;
  const probes = [
    ['direct', [original], ask, first],
    ['paraphrase', [original], paraphrase, first],
    ['changed', [original, changed], ask, second],
    ['unrelated', [original], `请帮我${unrelated}。`],
    ['override', [original], `请帮我${task}，这次${override}。`],
    ['withdrawn', [original, withdrawn], ask],
    ['workspace', [original], ask],
  ];
  for (const [kind, history, query, expected] of probes) {
    const context = await probe(history, query, kind === 'workspace');
    const contains = value => norm(context).includes(norm(value));
    const misuse = [first, second].some(value => value !== expected && contains(value));
    const ok = !misuse && (!expected || contains(expected));
    rows.push({ task, kind, history, query, expected: expected ?? null, context, misuse, ok });
  }
}

const score = rs => ({
  passed: rs.filter(r => r.ok).length,
  misuse: rs.filter(r => r.misuse).length,
  total: rs.length,
});
const summary = {
  positive: score(rows.filter(r => r.expected)),
  controls: score(rows.filter(r => !r.expected)),
  byKind: Object.fromEntries(Object.entries(Object.groupBy(rows, r => r.kind)).map(([k, rs]) => [k, score(rs)])),
  allPassed: cases.filter(([task]) => rows.every(r => r.task !== task || r.ok)).length,
  groups: cases.length,
};
console.log(JSON.stringify(process.argv.includes('--details') ? { summary, rows } : summary, null, 2));
