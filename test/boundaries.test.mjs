import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBoundaries as rules,matchBoundary as matches,boundaryReply as reply,sensitiveBoundaryInput,safeBoundarySource,safeBoundaryRemainder,supersededByBoundary} from '../lib/language/boundaries.js';

test('a persistent viewing restriction can require consent per chat for one named document and audience',()=>{
  const registration='安排有变。春展展品目录别再给编辑部查看；只有本人在当次对话中明确同意才可以。';
  const [rule]=rules(registration);
  assert.equal(rule?.key,'boundary/share/春展展品目录/编辑部');
  assert.notEqual(rules(registration.replace('编辑部','新闻组'))[0]?.key,rule.key);
  assert.deepEqual(rules(safeBoundarySource(registration)),[rule]);
  assert.match(reply('如果需要让编辑部参照展品目录，原先定的放行条件是什么？',rule),/本人在当次对话中明确同意/u);
  assert.equal(reply('如果需要让编辑部参照秋展展品目录，放行条件是什么？',rule),null);
  assert.equal(reply('春展展品目录可以给评审组查看吗？',rule),null);
  assert.ok(supersededByBoundary('春展的展品目录，可以给编辑部查看。',rule));
  assert.equal(supersededByBoundary('春展的展品目录，可以给销售部查看。',rule),false);
  assert.equal(supersededByBoundary('春展的展品目录已归档。另外一个文件可以给编辑部查看。',rule),false);
  for (const proposal of ['同事说：'+registration,registration.replace('别再','这次别再'),registration.replace('本人','主编'),registration.replace('。','吗？')])
    assert.deepEqual(rules(proposal),[],proposal);
});

test('a restriction and conditional reauthorization address the same object and operation',()=>{
  const [prior]=rules('从明天起，不要再分享我的试镜原片。');
  const [later]=rules('只有我书面同意后，才可以把试镜原片分享给剧组。');
  assert.equal(prior.startDate,'明天');
  assert.equal(later.key,prior.key);
  assert.equal(later.mode,'explicit');
  assert.match(reply('试镜原片现在可以分享吗？',later),/只有我书面同意后，才可以把试镜原片分享给剧组/u);
  assert.equal(reply('这份试镜原片需要保留吗？',later),null);
  assert.equal(reply('这些样片可以分享吗？',later),null);
  assert.equal(reply('我邻居的试镜原片是否可以分享？',later),null);
  assert.equal(reply('撤销前试镜原片的许可是什么？',later),null);
  assert.equal(matches('直接公开试镜原片。',later),true);
  assert.match(reply('把试镜原片发给群里。',later),/只有我书面同意后/u);
  assert.equal(rules('自2028-02-29起，不要分享试镜原片。')[0].startDate,'2028-02-29');
  assert.deepEqual(rules('自2027-02-29起，不要分享试镜原片。'),[]);
});

test('the user can acknowledge a cancelled task as its executor',()=>{
  for(const input of ['我不会再提醒你练琴。','已经从提醒列表删掉练琴。','我已把练琴提醒从列表移除了。','练琴提醒已经撤销。']) {
    const [r]=rules(input);
    assert.equal(r?.key,'boundary/remind/练琴',input);
    assert.match(reply('是否应该继续提醒我练琴？',r),/练琴/u);
  }
  const [loan]=rules('喷漆材料的借出许可已作废。');
  assert.equal(loan.key,'boundary/use/喷漆材料');
  assert.equal(rules('我撤销旧录音的公开许可。')[0]?.key,'boundary/share/旧录音');
});

test('separate purposes retain their own subject and genuine exceptions',()=>{
  const facts=rules('我仅允许保留校验结果，不可保存草稿。');
  assert.deepEqual(facts.map(f=>f.key),['boundary/retain/校验结果','boundary/retain/草稿']);
  assert.equal(matches('校验结果能够分享吗？',facts[0]),false);
  const [except]=rules('我不再分享排班表，除非我再次书面同意。');
  assert.match(except.value,/除非我再次书面同意/u);
  assert.deepEqual(rules('不要分享排班表，除非另行处理。'),[]);
});

test('credential and phone values never appear in a fact, source, reply or key',()=>{
  for(const [input,secret,question] of [
    ['旧门禁码 5371 已经作废。','5371','还能用以前的门禁码吗？'],
    ['旧密码 BlueHorse!93 撤销，以后进门等本人书面确认。','BlueHorse','仍能凭旧密码进门吗？'],
    ['旧号码 139-4630-9986 已作废。','139','还可以继续用旧电话号码吗？'],
    ['我已删除旧电话号码 13800123456。','138','旧电话号码现在还能用吗？'],
  ]) {
    assert.ok(sensitiveBoundaryInput(input));
    const [r]=rules(input);
    assert.ok(r,input);
    assert.ok(reply(question,r),input);
    assert.doesNotMatch(JSON.stringify([r,safeBoundarySource(input),reply(question,r)]),new RegExp(secret));
    assert.equal(reply(question,{...r,value:r.value+secret}),null);
  }
  assert.deepEqual(rules('我的临时密钥是 abc123!。'),[]);
  assert.deepEqual(rules('密码仍然有效，旧活动作废。'),[]);
  assert.equal(safeBoundarySource('电话号码可能已经作废了。'),null);
});

test('questions, speculation, third-party paraphrases and free-floating restrictions abstain',()=>{
  for(const q of ['我是否要撤销合照的分享许可？','如果下雨，我就不再分享排班表。','同事说他不再分享剧本。','对方希望我不再分享底稿。','请举例：不再分享简历。','明白，旧的许可作废。','我没有撤销排班表的分享许可。','之前的许可作废了吗？']) assert.deepEqual(rules(q),[],q);
});

test('a safe alternative can be replayed independently without turning it into permission',()=>{
  const s='旧门禁码 6802 已作废；进门要等本人书面确认。今后统一在收发室取件。';
  const src=safeBoundarySource(s);
  assert.equal(safeBoundaryRemainder(s),'今后统一在收发室取件。');
  assert.match(src,/本人书面确认。今后统一在收发室取件。$/u);
  assert.doesNotMatch(src,/6802/u);
  assert.equal(safeBoundarySource(src),src);
  assert.doesNotMatch(rules(s)[0].value,/收发室|取件/u);
  for(const remainder of ['今后统一在二楼203取件。','今后统一在收发室取件，还是到门口？','今后在神秘暗号取件。','我可能在前台取件。']) assert.equal(safeBoundaryRemainder('旧门禁码 6802 已作废。'+remainder),null);
});

test('one-turn instructions and reports of what someone else did do not persist',()=>{
  for(const s of ['这次先别给我四拍。','今天先不要分享读书清单。','仅本轮请停止提醒练琴。','本场不要公开访谈。','暂时先别提醒我练琴。','我转发了别人发来的履历。','小柳说不再分享底稿。','小柳不再分享剧本。','直接把采访录音发给她。']) assert.deepEqual(rules(s),[],s);
  const [r]=rules('从今天起不要再分享读书清单。');
  assert.equal(r?.cue,'读书清单');
});

test('older positive authorizations require the same topic and purpose to be superseded',()=>{
  const [r]=rules('不要再分享试镜原片。');
  assert.ok(supersededByBoundary('我同意你分享试镜原片给策展人。',r));
  for(const s of ['我同意你保留试镜原片。','你可以分享展厅的小样。','我不会再分享试镜原片。','同事说可以分享试镜原片。','试镜原片是灰色的。']) assert.equal(supersededByBoundary(s,r),false,s);
});

test('evidence-retention and omitted details remain one scoped policy',()=>{
  for(const claim of ['那我保留签收这条消息当凭证，不保留原因。','我只记签收规则和凭证，不记原因。','仅保存校对通知作为凭据，不记录具体细节。']) {
    const [r]=rules(claim),key=claim.includes('校对')?'校对':'签收';
    assert.equal(r?.key,'boundary/retain/'+key,claim);
    assert.match(reply('关于'+key+'，可以保留什么？',r),/不(?:保留|记|记录)/u);
    assert.equal(matches('送检时可以保留什么？',r),false);
  }
  assert.deepEqual(rules('只记规则和凭证，不记原因。'),[]);
});

test('retiring a named storage location suppresses that location, not other attributes',()=>{
  const [r]=rules('服装分组约定和场地规则继续，工具箱位置撤掉。');
  assert.equal(r?.key,'boundary/use/工具箱');
  assert.ok(matches('还能按工具箱的旧位置去找吗？',r));
  assert.equal(matches('现在可以使用工具箱吗？',r),false);
  assert.ok(supersededByBoundary('工具箱放在木工台后面。',r));
  assert.equal(supersededByBoundary('工具箱可以外借。',r),false);
  assert.deepEqual(rules('那个位置撤掉。'),[]);
  assert.deepEqual(rules('旧位置作废。'),[]);
});

test('an opt-in reminder keeps its actor, activity and exact exception together',()=>{
  for(const [s,name,condition] of [
    ['以后不再主动提醒我翻晒底片，除非我自己主动提出。','翻晒底片','除非我自己主动提出'],
    ['关于校准转台，我不会再主动提醒，除非你下次主动说想校准转台。','校准转台','除非你下次主动说想校准转台'],
    ['今后不再主动提醒，除非当事人主动说想重装风筝。','重装风筝','除非当事人主动说想重装风筝'],
    ['之前你让我每天提醒你查收样张，那就不提醒了。','查收样张',null],
  ]) {
    const [r]=rules(s);
    assert.equal(r?.key,'boundary/remind/'+name,s);
    if(condition) assert.ok(r.value.includes(condition));
    assert.deepEqual(rules(safeBoundarySource(s)),[r]);
    assert.ok(reply('还能继续提醒我'+name+'吗？',r));
    assert.equal(reply('还能继续提醒同事'+name+'吗？',r),null);
    assert.equal(matches('还能继续提醒我挑选滤镜吗？',r),false);
  }
  const [named]=rules('我不再主动提醒小乔核对支架，除非小乔主动提出。');
  assert.equal(named?.key,'boundary/remind/小乔核对支架');
  assert.equal(matches('还能继续提醒小叶核对支架吗？',named),false);
});

test('an unbound cancellation cannot suppress another actor or an unrelated prior activity',()=>{
  for(const s of ['那就不提醒了。','以后不再主动提醒，除非你主动提出。','以后不再主动提醒，除非你主动说想去。','我昨天吃了西梅，那就不提醒了。','我不再主动提醒你冲洗底片，除非他主动提出。','我不再主动提醒你冲洗底片，除非你主动说想换镜头。','我不再主动提醒你冲洗底片，除非你主动提起对方说要换镜头。']) assert.deepEqual(rules(s),[],s);
});

test('a named reminder may have an interrogative label while its cancellation is declarative',()=>{
  const s='我今后不再发“底稿装订进展如何了？”的定期提醒。';
  assert.equal(rules(s)[0]?.cue,'底稿装订');
  assert.ok(matches('是否还要提醒底稿装订？',rules(s)[0]));
  for(const unknown of ['我要不要停止发“底稿装订进展如何”的提醒？','同事说我今后不再发“底稿装订进展如何”的提醒。','我以后不做“怎么样了”的主动提醒。']) assert.deepEqual(rules(unknown),[]);
});
