import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { responseContext } from '../lib/harness/plugin.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { parseBoundaries } from '../lib/language/boundaries.js';
import { taskStyleOverride } from '../lib/retrieval/turn-intent.js';

const scope = { role: 'desk', subject: 'me', speaker: 'me', audience: ['me'] };
function setup(t) {
  const engine = new MemoryEngine(':memory:');
  t.after(() => engine.close());
  let at = 0;
  function save(text, extra = {}) {
    return engine.write({
      ...scope,
      text,
      at: ++at,
      id: String(at),
      captureEpisodes: 'conversation',
      ...extra,
    });
  }
  const read = (text, extra = {}) => ({ ...scope, text, at, ...extra });
  async function turn(text, extra) {
    const { result, states, plan } = await selectMemory({
      engine,
      read: read(text, extra),
      mind: true,
      reasoner: false,
    });
    return { ...result, context: responseContext(result, plan, new Set(), states, text) };
  }
  return { engine, save, read, turn };
}

test('the same activity keeps separate project preferences and a default', async (t) => {
  const { save, turn } = setup(t);
  save('我写周报时更喜欢用短句。');
  save('在青竹项目中，我写周报时更喜欢先列风险。');
  save('在红枫项目里，我写周报时更喜欢先列结果。');
  assert.equal((await turn('青竹项目，请帮我写周报。')).value, '先列风险');
  assert.equal((await turn('红枫项目，请帮我写周报。')).value, '先列结果');
  assert.equal((await turn('请帮我写周报。')).value, '用短句');
});

test('task rewording requires the same action and object, retaining scope and exact withdrawals', async (t) => {
  const { save, turn } = setup(t);
  save('在青松项目中，我审查接口时更喜欢先看兼容性。');
  save('我整理账单时更喜欢按时间排序。');
  save('我写总结时更喜欢分为两段。');
  assert.equal((await turn('青松项目，请帮我做一轮接口评审。')).value, '先看兼容性');
  assert.equal((await turn('帮我把这份账单整理一下。')).value, '按时间排序');
  assert.equal((await turn('请帮我写一份总结。')).value, '分为两段');
  for (const q of [
    '请帮我做一轮接口评审。',
    '青松项目，请帮我做一轮接口测试。',
    '请帮我翻译一份总结。',
    '请帮我写一份总结，这次只列标题。',
  ])
    assert.equal((await turn(q)).action, 'skip', q);
  save('我写一份总结时不再有固定偏好了。');
  assert.equal((await turn('请帮我写一份总结。')).action, 'skip');
});

test('a one-turn format stops fallback to unrelated episodes without changing the default', async (t) => {
  const { save, turn } = setup(t);
  save('我整理图稿时偏好按主题分组。');
  save('展览开幕又提前三十分钟。');
  for (const q of ['请帮我整理图稿，这次按作者排序。', '帮我整理图稿, 本次只列标题']) {
    const result = await turn(q);
    assert.equal(result.reason, 'current_instruction');
    assert.equal(result.context, undefined);
    assert.deepEqual(result.evidence, []);
  }
  assert.equal((await turn('请帮我整理图稿。')).value, '按主题分组');
  for (const q of [
    '请整理上次的图稿，这次按作者排序。',
    '请帮我回忆展览改了几次，这次用表格。',
    '请整理图稿，这次按什么排序？',
    '请翻译“帮我整理图稿，这次只列标题”。',
    '请发给客户，这次用英文。',
  ])
    assert.equal(taskStyleOverride(q), false, q);
});

test('a style preference guides the answer privately and never becomes the answer itself', async (t) => {
  const { save, turn } = setup(t);
  save('在蓝泉小组里，我整理纪要时偏好按议题分段。');
  const text = '蓝泉小组，请帮我整理纪要。';
  const result = await turn(text);
  assert.equal(result.action, 'adapt');
  assert.deepEqual(result.context, {
    items: [{ action: 'adapt', kind: 'preference', value: '按议题分段' }],
  });
  const prompt = renderMemoryContext(result.context, text);
  assert.match(prompt, /按议题分段/u);
  assert.doesNotMatch(prompt, /蓝泉|答：|我整理纪要时/u);
});

test('correction, withdrawal, and resumption only affect the scoped preference', async (t) => {
  const { save, read, turn, engine } = setup(t);
  const task = '在赤杉项目中，我正在准备演示。';
  save('我准备演示时偏好用表格。');
  const { keys } = save('在赤杉项目中，我准备演示时偏好突出细节。');
  save('在赤杉项目里，我准备演示时现在更喜欢展示全貌。');
  assert.equal((await turn(task)).value, '展示全貌');
  save('在赤杉项目中，我准备演示时不再有固定偏好了。');
  assert.equal((await turn(task)).action, 'skip');
  assert.equal(engine.recall(read(task, { selection: { keys } })).action, 'skip');
  assert.deepEqual(engine.listStates(read(task)), []);
  assert.deepEqual(engine.listObservations(read(task)), []);
  assert.equal((await turn('我正在准备演示。')).value, '用表格');
  save('在赤杉项目内，我准备演示时偏好使用图示。');
  assert.equal((await turn(task)).value, '使用图示');
});

test('project and activity must describe the same current request, even with a selected key', async (t) => {
  const { save, read, turn, engine } = setup(t);
  const { keys } = save('在青竹项目中，我写周报时更喜欢先列风险。');
  for (const text of [
    '请帮我写青竹项目的周报。',
    '我正在给青竹项目写周报。',
    '在青竹项目里，请帮我写周报。',
    '青竹项目，我正在写周报，帮我开个头。',
  ]) {
    const result = await turn(text);
    assert.equal(result.value, '先列风险', text);
    assert.equal(result.grounding, 'direct', text);
  }
  for (const text of [
    '请帮我写周报。',
    '请帮我写青竹项目的日报。',
    '我在青竹项目里。',
    '请帮我写新青竹项目的周报。',
    '青竹项目和白桦项目，请帮我写周报。',
    '青竹项目的活已经做完了，请帮我给红枫项目写周报。',
    '青竹项目中同事在写周报。',
    '青竹项目，我不写周报。',
    '在青竹项目中，我昨天在写周报。',
    '青竹项目，如果我写周报会怎么样？',
    '青竹项目，翻译“请帮我写周报”。',
    '青竹项目，请帮我写周报，这次先写结论。',
    '青竹项目，我写周报时现在更喜欢先给数据。',
  ]) {
    assert.equal((await turn(text)).action, 'skip', text);
    assert.deepEqual(engine.listStates(read(text)), [], text);
    assert.equal(
      engine.recall(read(text, { selection: { keys, source: 'semantic' } })).action,
      'skip',
      text,
    );
  }
});

test('an unscoped activity also requires the owner and an actual present task across repeated reads', async (t) => {
  const { save, read, engine, turn } = setup(t);
  save('我整理纪要时更喜欢按议题分段。');
  for (let i = 0; i < 14; i++) save('我的盒子' + i + '是白色。');
  assert.equal((await turn('帮我整理纪要。')).value, '按议题分段');
  for (const text of ['同事在整理纪要。', '我今天不整理纪要。', '我整理纪要时不再有固定偏好了。']) {
    assert.equal((await turn(text)).action, 'skip', text);
  }
  assert.equal(engine.recall(read('我在整理纪要。', { speaker: 'other' })).action, 'skip');
  assert.equal((await turn('我在整理纪要。')).value, '按议题分段');
  save('我整理纪要时取消之前的偏好。');
  assert.equal((await turn('我在整理纪要。')).action, 'skip');
});

test('legacy unscoped rows and excerpts cannot widen a project only preference', async (t) => {
  const { save, read, engine } = setup(t);
  const excerpt = '我制定计划时更喜欢先列资源。';
  const text = '在南星项目中，' + excerpt;
  const fact = {
    key: 'preference/制定计划',
    kind: 'preference',
    mode: 'adapt',
    cue: '制定计划',
    value: '先列资源',
  };
  for (const proposal of [fact, { ...fact, quote: excerpt }]) {
    save(text, { facts: [proposal] });
    const other = read('帮我制定计划。');
    assert.equal(engine.recall(other).action, 'skip');
    assert.deepEqual(engine.listStates(other), []);
  }
});

test('an activity containing 时 and a command still have a single authenticated scope', async (t) => {
  const { save, turn } = setup(t);
  save('在飞鸢组里，我制定时间表时更喜欢分栏排版。', { command: true });
  assert.equal((await turn('帮我制定飞鸢组的时间表。')).value, '分栏排版');
  assert.equal((await turn('帮我制定时间表。')).action, 'skip');
});

test('a private update, tie or specific object must not yield a general default', async (t) => {
  const { save, read, engine, turn } = setup(t);
  const audience = ['me', 'visitor'];
  const { keys } = save('我画线路图时偏好标出里程。', { audience });
  save('我绘制线路图时偏好先标出绕行路线。');
  const q = '请帮我画线路图。';
  assert.equal((await turn(q)).value, '先标出绕行路线');
  assert.equal(engine.recall(read(q, { audience, selection: { keys } })).action, 'skip');
  save('我起草日报时偏好分段。', { at: 3 });
  save('我写日报时偏好单行。', { at: 3 });
  assert.equal((await turn('请帮我撰写日报。')).action, 'skip');
  save('我给这个类补单测时偏好模拟网络。');
  assert.equal((await turn('帮我写单元测试。')).action, 'skip');
});

test('paraphrases retain the full task object and reject negation, attribution and temporary overrides', async (t) => {
  const { engine, read, save, turn } = setup(t);
  save('我撰写邀请函时更喜欢用短句。');
  save('我归整资料文件夹时偏好按主题分类。');
  save('我压缩视频时更喜欢保留原声。');
  save('我导出账单时更喜欢保留小数。');
  save('我编写集成测试时更喜欢隔离依赖。');
  for (const [q, want] of [
    ['帮我起草一封邀请函。', '用短句'],
    ['请把资料目录整理好。', '按主题分类'],
    ['请把这几段视频的体积缩小。', '保留原声'],
    ['把这份账单存成文件给我。', '保留小数'],
    ['请帮我给这个模块补几个集成测试。', '隔离依赖'],
  ]) {
    const r = await turn(q);
    assert.equal(r.action, 'adapt', q);
    assert.equal(r.value, want, q);
    assert.equal(engine.recall(read(q, { speaker: 'other' })).action, 'skip');
  }
  for (const q of [
    '帮我翻译邀请函。',
    '帮我起草一封正式邀请函。',
    '帮我起草邀请函后发送。',
    '请帮我起草邀请函，这次多点细节。',
    '我不想写邀请函。',
    '如果我起草邀请函呢？',
    '同事在写邀请函。',
    '请把账单发给我。',
    '把账单存成文件给我会怎样？',
    '请帮我整理客户资料目录。',
    '请把这几段视频的时长缩小。',
    '帮我写单元测试。',
  ])
    assert.deepEqual(engine.listStates(read(q)), [], q);
});

test('the latest equivalent task shadows older records, even on narrowed or private reads', async (t) => {
  const { save, read, turn, engine } = setup(t);
  const { keys } = save('我写月报时偏好先列数据。');
  save('我起草月报时更喜欢先列重点。');
  const q = '请帮我写月报。';
  assert.equal((await turn(q)).value, '先列重点');
  assert.equal(engine.recall(read(q, { selection: { keys } })).action, 'skip');
  save('我撰写月报时取消之前的偏好。');
  assert.equal((await turn(q)).action, 'skip');
  assert.equal(engine.recall(read(q, { selection: { keys } })).action, 'skip');
  save('我写月报时偏好先写风险。');
  assert.equal((await turn('请帮我起草月报。')).value, '先写风险');
  save('在海风项目中，我起草月报时更喜欢突出测试结果。');
  assert.equal((await turn('海风项目，请帮我写月报。')).value, '突出测试结果');
  save('在海风项目中，我撰写月报时不再有特别偏好了。');
  assert.equal((await turn('海风项目，请帮我写月报。')).action, 'skip');
  assert.equal((await turn(q)).value, '先写风险');
});

test('revoking a style for a sharing or storage task does not create an unrelated policy', async (t) => {
  const { save, turn } = setup(t);
  for (const [activity, cancellation] of [
    ['写发布公告', '不再有固定偏好了'],
    ['备份文档', '取消之前的偏好'],
    ['做公开展示', '不再有特别偏好'],
  ]) {
    const task = '请帮我' + activity + '。';
    save('我' + activity + '时更喜欢按照日期排序。');
    assert.equal((await turn(task)).value, '按照日期排序', activity);
    const update = '我' + activity + '时' + cancellation + '。';
    assert.deepEqual(parseBoundaries(update), []);
    save(update);
    assert.equal((await turn(task)).action, 'skip', activity);
  }
  assert.equal(parseBoundaries('不要分享我的写作偏好。')[0]?.kind, 'boundary');
  assert.equal(parseBoundaries('我写发布公告时不要分享内部草稿。')[0]?.kind, 'boundary');
});
