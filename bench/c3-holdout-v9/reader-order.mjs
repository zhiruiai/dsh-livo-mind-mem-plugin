import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { mkdtempDisposable, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
const [baseline, actual, output] = process.argv.slice(2);
const load = async (archive) => {
  const work = await mkdtempDisposable(join(tmpdir(), 'dsh-render-contrast-'));
  try {
    execFileSync('tar', ['-xf', resolve(archive), '-C', work.path]);
    return (await import(pathToFileURL(join(work.path, 'package/lib/answer/presentation.js')).href))
      .renderMemoryContext;
  } finally {
    await work.remove();
  }
};
const render = [await load(baseline), await load(actual)];
const pairs = [
  ['邱禾：我带了一卷纸胶带。', '沙棠：我借了一盒彩铅。'],
  ['游澄：窗框还要再刷一遍。', '蔺敏：新的颜料放在这里。'],
  ['阮风：昨晚我去拿乐谱了。', '远青：我是今天早晨去的。'],
  ['金蛩：课后我去晾晒剪纸。', '柏年：我已经拿走了剪刀。'],
];
const rows = [];
for (const [index, pair] of pairs.entries()) {
  for (const earlier of [0, 1]) {
    // The selector may rank the later turn above the earlier turn. Hold that
    // evidence order and its timestamps fixed for both reader presentations.
    const query =
      index % 2 ? '哪位是较晚开口的？只回复记录中的姓名。' : '哪位是先开口的？只回复记录中的姓名。';
    const expected = pair[index % 2 ? 1 - earlier : earlier].split('：')[0];
    const evidence = [
      { id: 'later', at: 40, quote: pair[1 - earlier] },
      { id: 'earlier', at: 10, quote: pair[earlier] },
    ];
    for (const arm of (index + earlier) % 2 ? [1, 0] : [0, 1]) {
      const context = render[arm](
        { tentative: true, selectedSources: true, sourceOrder: 'relevance', evidence },
        query,
        240,
      );
      const body = {
        model: 'qwen-1.5b',
        temperature: 0,
        seed: 42,
        max_tokens: 32,
        stream: false,
        messages: [
          { role: 'system', content: '你是一个中文对话助手。请根据以往的记录简短回答当前问题。' },
          { role: 'user', content: context },
          { role: 'user', content: query },
        ],
      };
      const req = await fetch('http://127.0.0.1:19942/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert(req.ok);
      const response = (await req.json()).choices[0].message.content.trim();
      rows.push({
        index,
        earlier,
        expected,
        arm,
        context,
        response,
        pass: response.replace(/[。！!\s]/gu, '') === expected,
      });
    }
  }
}
const result = {
  archiveSHA: await Promise.all(
    [baseline, actual].map(async (p) =>
      createHash('sha256')
        .update(await readFile(p))
        .digest('hex'),
    ),
  ),
  source:
    'Synthetic presentation-unit comparison via local Qwen, deliberately later-ranked-first paired contexts, not a full retrieval or host test.',
  rows,
};
await writeFile(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log([0, 1].map((a) => rows.filter((r) => r.arm === a && r.pass).length));
