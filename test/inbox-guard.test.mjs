import assert from 'node:assert/strict';
import test from 'node:test';
import { guardInbox } from '../lib/harness/inbox-guard.js';

class Inbox {
  events = [];
  splice(target, start, count, inserted) {
    this.events.push({ target, start, count, inserted });
    return inserted;
  }
}
const human = (...parts) => ({
  source: { kind: 'user' },
  content: parts.map((text) => ({ type: 'text', text })),
});
function host(sensitive = (text) => text.includes('隐私样本')) {
  const agent = { inbox: new Inbox() };
  const events = {};
  const ctx = {
    get: (name) => name === 'agents' && { list: () => [agent] },
    on: (name, fn) => (events[name] = fn),
    effect: (setup) => (events.close = setup()),
  };
  guardInbox(ctx, sensitive);
  return { agent, events };
}

test('blocks a whole inbox splice before persistence, including split text and edits', () => {
  const {
    agent: { inbox },
    events,
  } = host();
  const split = human('隐私', '样本');
  split.content.splice(1, 0, { type: 'image' });
  for (const m of [human('隐私样本'), split]) {
    assert.throws(() => inbox.splice('next-step', 0, 1, [human('safe'), m]), {
      message: 'Private input blocked. Use /mindmem instead.',
    });
  }
  assert.equal(inbox.events.length, 0);
  const safe = [human('普通消息'), { ...human('隐私样本'), source: { kind: 'plugin' } }];
  assert.equal(inbox.splice('next-turn', Infinity, 0, safe), safe);
  assert.deepEqual(inbox.events, [
    { target: 'next-turn', start: Infinity, count: 0, inserted: safe },
  ]);
  events.close();
  assert.equal(Object.hasOwn(inbox, 'splice'), false);
});

test('guards new agents once, restores on disposal and preserves later wrappers', () => {
  const { agent, events } = host(() => {
    throw Error('隐私样本');
  });
  const fresh = { inbox: new Inbox() };
  const original = fresh.inbox.splice;
  events['agent/created']({ agent: fresh });
  const wrapped = fresh.inbox.splice;
  events['agent/created']({ agent: fresh });
  assert.equal(fresh.inbox.splice, wrapped);
  assert.throws(() => fresh.inbox.splice('next-turn', 0, 0, [human('test')]), {
    message: 'Private input blocked. Use /mindmem instead.',
  });
  events['agent/disposed']({ agent: fresh });
  assert.equal(fresh.inbox.splice, original);
  const later = agent.inbox.splice.bind(agent.inbox);
  agent.inbox.splice = later;
  events.close();
  assert.equal(agent.inbox.splice, later);
  assert.doesNotThrow(() => later('next-turn', 0, 0, [human('test')]));
});
