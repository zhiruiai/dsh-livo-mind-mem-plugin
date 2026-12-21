// Node 24. Run against two compiled lib directories. No host, model or network.
// Measures warm selectMemory calls on synthetic Chinese records, not answer quality.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [baseline, candidate, size = '384', rounds = '256'] = process.argv.slice(2);
const records = Number(size),
  queries = Number(rounds),
  warmup = 18;
assert(
  baseline && candidate,
  'node bench/v11/retrieval.mjs <baseline-lib> <candidate-lib> [records] [queries]',
);
assert(Number.isInteger(records) && records >= 12 && records <= 512, 'records must be 12..512');
assert(Number.isSafeInteger(queries) && queries > 0, 'queries must be a positive integer');

const names = '黎清 童旭 廖春 赵风 颜敏 商林 常遥 黄山 孟辰 苏寒 姚夏 陆鸿'.split(' ');
const items =
  '彩色画笔 黄铜吊灯 银色衣架 铁皮工具箱 红木摆件 玻璃茶杯 水彩颜料 白色画布 黑色雨衣 伸缩雨伞 登山手杖 草编花盆'.split(
    ' ',
  );
const places =
  '棉花巷 荷花桥 杏花路 渔人码头 北城公园 陶瓷厂 工业园 菜市场 百货商店 银杏街 吉安书店 翠柳小区'.split(
    ' ',
  );
const times = '早上十点 下午三点 下午五点 晚上七点 中午十二点 清晨六点'.split(' ');
const corpus = Array.from({ length: records }, (_, i) => {
  const who = names[i % 12],
    item = items[Math.floor(i / 12) % 12],
    date = (i % 30) + 1 + '号';
  const where = places[(i * 11 + Math.floor(i / 24)) % 12];
  const when = times[(i * 5 + Math.floor(i / 6)) % 6];
  const text =
    date + when + '，' + who + '在' + where + '买了' + item + '，准备带回工作室给同事看。';
  const question = [
    who + date + '在哪儿买了' + item + '？',
    date + '谁在' + where + '买了' + item + '？',
    who + '在' + where + '买了什么东西？',
    who + '在哪里购买了' + item + '？',
  ][Math.floor(i / 2) % 4];
  return { text, question };
});

// Deterministic 16-bin character counts stand in for a remote embedding service.
const fixture = { url: 'https://embeddings.invalid/v1', model: 'fixture' };
let calls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  assert.equal(String(url), fixture.url + '/embeddings');
  calls++;
  const { input } = JSON.parse(init.body);
  const data = input.map((text, index) => {
    const embedding = Array(16).fill(0);
    for (const ch of text) embedding[ch.codePointAt(0) % 16]++;
    return { index, embedding };
  });
  return Response.json({ data });
};

const runs = [];
try {
  for (const dir of [baseline, candidate]) {
    const load = (file) => import(pathToFileURL(resolve(dir, file)).href);
    const { MemoryEngine } = await load('memory/engine.js');
    const { selectMemory } = await load('retrieval/selection.js');
    const engine = new MemoryEngine(':memory:');
    const scope = { speaker: '陶方', subject: '陶方', audience: ['陶方'], role: '助手' };
    const reads = corpus.map(({ question }) => ({ ...scope, at: records + 100, text: question }));
    runs.push({ engine, selectMemory, reads });
    corpus.forEach(({ text }, i) =>
      engine.write({
        ...scope,
        at: i + 1,
        id: 'entry-' + i,
        text,
        captureEpisodes: 'conversation',
        facts: [],
      }),
    );
    assert.equal(engine.listObservations({ ...scope, at: records + 100 }).length, records);
  }

  console.log({ node: process.version, records, queries, warmup });
  for (const semantic of [undefined, fixture]) {
    const samples = [[], []];
    const requests = [0, 0];
    for (let i = -warmup; i < queries; i++) {
      const out = [];
      // Reverse the order on alternate turns. Exclude setup and comparisons from timing.
      for (const index of i % 2 ? [1, 0] : [0, 1]) {
        const { engine, selectMemory, reads } = runs[index];
        const read = reads[Math.abs(i * 23) % records];
        const params = { engine, read, semantic, reasoner: false, mind: true };
        const before = calls;
        const start = performance.now();
        const { result } = await selectMemory(params);
        if (i >= 0) samples[index].push(performance.now() - start);
        requests[index] += calls - before;
        out[index] = result;
      }
      assert.deepEqual(out[1], out[0], 'retrieval changed on turn ' + i);
    }
    for (const n of requests) assert.equal(n > 0, Boolean(semantic), 'check vector fixture usage');
    console.log(
      semantic ? 'Local 16D fixture' : 'Lexical only',
      '— all decisions and evidence match',
    );
    console.table(
      samples.map((times, i) => {
        times.sort((a, b) => a - b);
        const ms = (p) => Number(times[Math.floor(times.length * p)].toFixed(3));
        return { version: i ? 'candidate' : 'baseline', p50_ms: ms(0.5), p90_ms: ms(0.9) };
      }),
    );
  }
} finally {
  globalThis.fetch = originalFetch;
  for (const { engine } of runs) engine.close();
}
