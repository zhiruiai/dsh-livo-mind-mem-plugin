import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventDay, normalizeWeekdays } from '../lib/language/event-day.js';
import { MemoryEngine } from '../lib/memory/engine.js';
import { selectMemory } from '../lib/retrieval/selection.js';
import { linkedTopic } from '../lib/retrieval/neighbourhood.js';
import { sharedClues } from '../lib/retrieval/evidence-pair.js';

test('a target dimension does not excuse a correction or a second target', () => {
  const q = '卧室窗帘拆掉折边后还应该往上折多少厘米？';
  const target = '我打算把卧室窗帘的下沿改到离地九厘米。';
  const rows = [
    '卧室旧窗帘原先的下沿离地五厘米。',
    target,
    '卧室窗帘的折边拆开之后，放平比以前长四厘米。',
  ];
  const find = (list) =>
    linkedTopic(
      q,
      sharedClues(q, ''),
      list.map((value, at) => ({ value, at })),
      false,
    );
  assert.deepEqual(
    find(rows)?.evidence.map((e) => e.value),
    rows,
  );
  assert(!find(rows.with(1, '更正，' + target)));
  assert(!find(rows.with(1, target + '刚才说错了。')));
  assert(!find([...rows, target.replace('九厘米', '六厘米')]));
});

test('frequencies and the verb before a weekday do not supply another date', () => {
  const days = (s) => normalizeWeekdays(s).match(eventDay) ?? [];
  assert.deepEqual(days('为了赶上星期日开放日，改成隔周一次。'), ['周日']);
  assert.deepEqual(days('每周一次，周一晨会。'), ['周一']);
  assert.deepEqual(days('上上周日、上周日、本周日和下周一。'), [
    '上上周日',
    '上周日',
    '本周日',
    '下周一',
  ]);
});

const cases = [
  [
    '晨光剧场的儿童舞会照安排几点结束？',
    [
      '晨光剧场的儿童舞会下午两点正式开场。',
      '晨光儿童舞会安排了两轮，上半场35分钟，下半场25分钟。',
      '儿童舞会场间晨光留了十分钟给大家喝水。',
    ],
  ],
  [
    '蓝湾亲子营最多能接待几组家庭？',
    [
      '蓝湾大厅一共摆了五十把椅子。',
      '蓝湾亲子营先留八把椅子给志愿者，余下的全给参加的家庭。',
      '蓝湾这场每组家庭固定两名大人和一个孩子，每人一把椅子。',
    ],
  ],
  [
    '竹林馆的素描小组第三次见面挪到几月几日？',
    [
      '竹林馆素描小组头一次见面是10月8日。',
      '竹林馆这期素描照隔周一次排，两次见面之间正好十四天。',
      '素描小组第三次碰上竹林馆整修，这一次比原计划往后挪三天。',
    ],
  ],
  [
    '照维修部的说法，我的台灯最早几月几日能取？',
    [
      '我的台灯拿到维修部的时候是六月九日，正好是星期三。',
      '师傅说台灯送来后的第三个营业日就可以取，送来那天不计。',
      '维修部每逢周五和周六歇业，其他日子正常开门。',
    ],
  ],
];

for (const [text, notes] of cases) {
  test('complete evidence independent of insertion order and selector for ' + text, async (t) => {
    t.mock.method(globalThis, 'fetch', async () => {
      throw new Error('offline');
    });
    const scope = { role: 'assistant', speaker: 'me', subject: 'me', audience: ['me'] };
    const rows = [
      ...notes,
      '下回见面的时候我把围巾带给你。',
      ...Array.from({ length: 66 }, (_, i) => '我看到第' + i + '号渡船靠岸了。'),
    ];
    const entries = rows.map((value, i) => ({
      ...scope,
      id: 'r' + i,
      text: value,
      at: 100 + i,
      facts: [],
      captureEpisodes: 'conversation',
    }));
    for (const order of [entries, entries.toReversed()]) {
      const engine = new MemoryEngine(':memory:');
      t.after(() => engine.close());
      for (const row of order) engine.write(row);
      for (const evidenceSelector of [false, 'adaptive']) {
        const { result } = await selectMemory({
          engine,
          read: { ...scope, text, at: 300 },
          mind: true,
          reasoner: false,
          evidenceSelector,
          privateArchive: true,
          semantic: { url: 'http://127.0.0.1:1/v1/embeddings', model: 'fixture' },
        });
        assert.deepEqual(
          result.evidence.map((e) => e.text),
          notes,
        );
      }
    }
    assert.equal(fetch.mock.callCount(), 0);
  });
}
