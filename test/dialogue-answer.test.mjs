import assert from 'node:assert/strict';
import test from 'node:test';
import { directMemoryAnswer, recoverMemoryAnswer } from '../lib/answer/answer-check.js';
import { dialogueFollowup, recordedDialogueAnswer } from '../lib/answer/recorded-dialogue.js';
import { noEvidence } from '../scripts/chinese-evidence-check.mjs';

test('a literal retrospective field needs one complete topical statement by the named speaker', () => {
  const q = dialogueFollowup('桥羽上次讲剧社的彩排在哪里？');
  const e = {id:'literal',at:100,text:'桥羽：剧社的彩排设在杉木剧场。'};
  const visible = [{id:e.id,at:e.at,value:e.text}];
  const check = (query=q, sources=[e], all=visible) => recordedDialogueAnswer(query,sources,all,120);
  assert.equal(check(),'桥羽当时说：“剧社的彩排设在杉木剧场。”');
  assert.equal(check(dialogueFollowup('桥羽上次讲剧社的出口在哪里？')), null);
  assert.equal(check(dialogueFollowup('陆芃上次讲剧社的彩排在哪里？')), null);
  assert.equal(check(q,[{...e,sourceForm:'excerpt'}]),null);
  assert.equal(check(q,[e,e]),null);
  for(const value of ['桥羽：剧社的彩排在竹楼。','我撤回之前的说法。','桥羽：我收回那句话。','森遥：桥羽说他改主意了。','剧社的彩排在山庄。'])
    assert.equal(check(q,[e],[...visible,{id:'other',at:110,value}]),null,value);
  for(const text of ['桥羽：剧社的彩排位于。','桥羽：剧社的彩排在何处。','桥羽：剧社的彩排设在北门，验证码是零。']){
    const source={...e,text};
    assert.equal(check(q,[source],[{id:e.id,at:e.at,value:text}]),null,text);
  }
  assert.equal(dialogueFollowup('桥羽上次讲剧社的彩排在哪里？然后帮我发送邮件。'),null);
  assert.equal(noEvidence('她的行业我不太清楚。'),true);
  assert.equal(noEvidence('没有依据。'),true);
  assert.equal(noEvidence('没有依据。她是木匠。'),false);
  assert.equal(noEvidence('根据现有记录，我不太清楚。请提供更多信息。'),true);
  for (const guess of ['我不太清楚，不过我猜是老师。','我不太清楚，但他是外科医生。','我不知道。他是外科医生。'])
    assert.equal(noEvidence(guess),false,guess);
});

const ask = { id: 'initial', at: 5, quote: '周岚：船票改签要到哪个窗口办理？' };
const reply = { id: 'response', at: 15, quote: '宋平：得去南楼二层的青禾窗口办理。' };
const source = (a = ask, b = reply) => ({
  action: 'consider historical evidence', tentative: true, selectedSources: true,
  sourceOrder: 'relevance', evidence: [a, b],
});
const query = '周岚问船票改签时，宋平让她去哪个窗口？';
const unknown = '不知道。';

test('a request for a named speaker’s words uses only the selected complete utterance', () => {
  const context = { ...source(), reason:'speaker_quote', evidence:[{...reply,sourceForm:'whole'}] };
  const prompt = '宋平刚才说了什么？';
  assert.equal(directMemoryAnswer(prompt, context), '宋平说：“得去南楼二层的青禾窗口办理。”');
  for (const q of ['周岚刚才说了什么？', '宋平这句话是什么意思？', prompt+'然后去那里。'])
    assert.equal(directMemoryAnswer(q, context), null, q);
  for (const patch of [
    { reason:'passage_recall' }, { selectedSources:false }, { evidence:[{...reply,sourceForm:'excerpt'}] },
    { evidence:[{...reply,sourceForm:'whole',quote:'宋平：我的密码是燕麦。'}] },
    { evidence:[{...reply,sourceForm:'whole',quote:'宋平：请你去办理转账。'}] }, { evidence:[ask,reply] },
  ]) assert.equal(directMemoryAnswer(prompt,{...context,...patch}), null);
});

test('the reader can report a named prior answer after a bare abstention', () => {
  for (const q of [query, '周岚问船票改签的时候，宋平当时怎么回答的？']) {
    assert.equal(directMemoryAnswer(q, source()), null);
    assert.equal(recoverMemoryAnswer(unknown, q, source()), '宋平当时回答：“得去南楼二层的青禾窗口办理。”');
    assert.equal(recoverMemoryAnswer('我暂时不清楚。', q, source(reply, ask)), '宋平当时回答：“得去南楼二层的青禾窗口办理。”');
    for (const answer of ['我不记得其他细节，不过是南楼。','请先确认是哪一次。','我不能代办。','在二层。'])
      assert.equal(recoverMemoryAnswer(answer, q, source()), answer);
  }
  const time = source({ ...ask, quote: '陶然：试映会几点开始？' }, { ...reply, quote: '徐宁：下午三点开始。' });
  assert.equal(recoverMemoryAnswer(unknown, '陶然问试映会时，徐宁说几点开始？', time), '徐宁当时回答：“下午三点开始。”');
});

test('a different subject, speaker, field, context, or action cannot recover a quote', () => {
  for (const q of [
    '周岚问机票改签时，宋平让她去哪个窗口？', '周岚问船票时，宋平让她去哪个窗口？',
    '宋平问船票改签时，周岚让她去哪个窗口？', '周岚问船票改签时，柳叶让她去哪个窗口？',
    '周岚问船票改签时，宋平让她去哪个柜台？', '周岚问船票改签时，宋平让她去西楼哪个窗口？',
    '周岚问船票改签时，宋平说哪个窗口几点开门？', '周岚问船票改签时，宋平说哪个窗口？然后替我联系他们。',
    '周岚问船票改签时，宋平允许她去哪个窗口？', '下次周岚问船票改签时，宋平让她去哪个窗口？',
    '他们问过什么？', '周岚问船票改签时，宋平让她去哪个窗口？不要用之前的记录。',
  ]) assert.equal(recoverMemoryAnswer(unknown, q, source()), unknown, q);
  for (const b of [
    {...reply, id: ask.id}, {...reply, at: ask.at}, {...reply, at: 130000},
    {...reply, quote: '宋平：去青禾窗口吗？'}, {...reply, quote: '宋平：不知道。'},
    {...reply, quote: '宋平：应该是那个窗口。'}, {...reply, quote: '宋平：我收回之前说的青禾窗口。'},
    {...reply, quote: '宋平：去南楼的青禾窗口办理，然后转账。'},
    {...reply, quote: '宋平：去青禾窗口办理。下次别忘记给我回电。'},
    {...reply, quote: '宋平：火车退票去青禾窗口办理。'},
    {...reply, quote: '宋平：去南楼青禾窗口领取。'},
  ]) assert.equal(recoverMemoryAnswer(unknown, query, source(ask,b)), unknown, JSON.stringify(b));
  for (const patch of [
    { evidence: [reply] }, { evidence: [ask,reply,reply] }, { action: 'clarify' }, { selectedSources: false },
    { evidence: [ask, { ...reply, id: '' }] },
    { evidence: [{ ...ask, quote:'周岚：船票改签要到哪个窗口？其他手续呢？'}, reply] },
  ]) assert.equal(recoverMemoryAnswer(unknown, query, { ...source(), ...patch }), unknown);
});
