import assert from 'node:assert/strict';
import test from 'node:test';
import { locateDialogueHistory } from '../lib/retrieval/dialogue-history.js';

const exchange = [
  { at: 5000, value: '沈宁：等潮水退下去再开工。' },
  { at: 4500, value: '乔安：防波堤的测绘什么时候开工？' },
];
const later = [...Array(17)].map((_, i) => ({ at: 995000-i*1000, value: '图书馆收到了本月的报纸。' }));

test('finds the named topic in an older exchange amongst unrelated personal records', () => {
  assert.deepEqual(locateDialogueHistory('乔安之前说的防波堤测绘什么时候开工？', [...later,...exchange]), exchange);
  assert.deepEqual(locateDialogueHistory('他们当时怎么说？', [...later,...exchange]), []);
  assert.deepEqual(locateDialogueHistory('乔安之前说的游泳课什么时候开？', [...later,...exchange]), []);
  assert.deepEqual(locateDialogueHistory('乔安和关远上次讨论防波堤测绘时说了什么？', [...later,...exchange]), []);
});

test('two matching exchanges and a later correction both prevent stale attribution', () => {
  const old = exchange.map(r => ({...r,at:r.at-1_000_000}));
  const query = '乔安之前说的防波堤测绘什么时候开工？';
  assert.deepEqual(locateDialogueHistory(query,[...later,...exchange,...old]),[]);
  assert.deepEqual(locateDialogueHistory(query,[{at:900000,value:'刚才那条说错了，需要更正。'},...exchange]),[]);
  assert.deepEqual(locateDialogueHistory(query,[...later,{at:5500,value:'沈宁：更正，我说错了。'},...exchange]),[]);
});
