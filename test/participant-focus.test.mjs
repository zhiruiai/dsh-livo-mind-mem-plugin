import assert from 'node:assert/strict';
import test from 'node:test';
import { directMemoryAnswer } from '../lib/answer/answer-check.js';
import { renderMemoryContext } from '../lib/answer/presentation.js';
import { focusedConversationFact } from '../lib/language/chinese-factual-evidence.js';

const sources = (...quotes) => quotes.map((quote, i) => ({ id: String(i), quote }));
const context = (...quotes) => ({
  selectedSources: true,
  tentative: true,
  evidence: sources(...quotes),
});

test('a responsibility question selects a single explicit assignment in either direction', () => {
  for (const quote of [
    '陈曦负责投影仪，许田负责调音台。',
    '许田负责调音台。陈曦负责投影仪。',
    '调音台由许田负责，投影仪由陈曦负责。',
  ]) {
    for (const q of ['投影仪出了问题，我应该找谁？', '投影仪由谁负责？', '谁负责投影仪？']) {
      const data = context(quote);
      const rendered = renderMemoryContext(data, q);
      assert.match(rendered, /陈曦/u);
      assert.doesNotMatch(rendered, /许田|调音台/u);
      assert.ok(quote.includes(focusedConversationFact(q, data.evidence).quote));
      assert.equal(directMemoryAnswer(q, data), null);
    }
    const rendered = renderMemoryContext(context(quote), '许田负责什么？');
    assert.match(rendered, /调音台/u);
    assert.doesNotMatch(rendered, /陈曦|投影仪/u);
  }
});

test('another person’s assignments do not establish a visitor’s duties', () => {
  const known = '江岚负责书展的布置，许田管书展的签到。';
  const visit = '陈曦也来书展参加交流。';
  const q = '根据之前的记录，能确定陈曦负责书展的什么工作吗？';
  const data = context(known, visit);
  const rendered = renderMemoryContext(data, q);
  assert.match(rendered, /陈曦也来书展参加交流/u);
  assert.match(rendered, /无法确定.{0,10}分工/u);
  assert.doesNotMatch(rendered, /江岚|布置|签到/u);
  assert.equal(directMemoryAnswer(q, data), null);
  assert.match(renderMemoryContext(context(known, '陈曦管书展的后勤。'), q), /后勤/u);
  assert.doesNotMatch(renderMemoryContext(context(known, '陈曦是书展的管理员。'), q), /无法确定/u);
});

test('an explicit personal choice keeps the owner and object together', () => {
  const q = '给我自己准备一杯咖啡，选哪种？';
  const own = '我喝咖啡只要拿铁，美式留给江岚。';
  const other = '江岚喝咖啡只要美式。';
  for (const quotes of [[own, other], [other, own], [own]]) {
    const data = context(...quotes);
    const rendered = renderMemoryContext(data, q);
    assert.match(rendered, /我喝咖啡只要拿铁/u);
    assert.doesNotMatch(rendered, /美式|江岚/u);
    assert.equal(directMemoryAnswer(q, data), null);
    assert.equal(renderMemoryContext(data, q, 5), '');
  }
  for (const query of [
    '给我同事准备咖啡，选哪种？',
    '给我自己选哪种果汁？',
    '我喝咖啡，应该选哪种杯子？',
    '我和江岚分别喝哪种咖啡？',
  ]) {
    assert.equal(focusedConversationFact(query, sources(own, other)), null);
  }
  assert.equal(focusedConversationFact('我平时喝哪种咖啡？', sources(own, other))?.value, '拿铁');
});

test('competing assignments, qualified choices and transcripts keep their context', () => {
  const q = '谁负责摄影？';
  for (const quote of [
    '许田负责摄影，江岚负责摄影。',
    '如果下雨，许田负责摄影。',
    '许田负责摄影，后来换成了江岚。',
    '许田负责摄影器材，江岚负责摄影场地。',
    '林阳：许田负责摄影，江岚负责音响。',
    '小许说，许田负责摄影，江岚负责音响。',
  ])
    assert.equal(focusedConversationFact(q, sources(quote)), null, quote);
  const choice = '给我本人选哪种咖啡？';
  assert.equal(
    focusedConversationFact(q, [{ quote: '许田负责摄影', sourceForm: 'excerpt' }]),
    null,
  );
  for (const quotes of [
    ['我喝咖啡只要拿铁。', '我喝咖啡首选美式。'],
    ['我喝咖啡只要拿铁，但今天要美式。'],
    ['我喝咖啡只要不加糖就可以。'],
    ['我喝咖啡只要发送文件。'],
    ['陈曦：我喝咖啡只要拿铁。'],
    ['我喝咖啡只要拿铁。', '除了周末。'],
  ])
    assert.equal(focusedConversationFact(choice, sources(...quotes)), null, quotes[0]);
});
