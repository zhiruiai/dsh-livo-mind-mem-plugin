import assert from 'node:assert/strict';
import test from 'node:test';
import { weekdayTripQuestion, recordedWeekdayAnswer } from '../lib/answer/weekday-schedule.js';

const question = '那星期日能坐这趟船吗？';
const ask = {id:'a',at:100,value:'章芜：去蓝屿的溪月号哪天开？'};
const answer = {id:'b',at:200,value:'童云：溪月号只在星期六开。'};
function reply(q, a=ask, b=answer, others=[], selected=[a,b]) {
  const check=weekdayTripQuestion(q);
  return check && recordedWeekdayAnswer(check,selected.map(r=>({id:r.id,at:r.at,text:r.value})),[...others,b,a],300);
}
test('a weekday question follows the one cited inclusive and exclusive timetable',()=>{
  assert.match(reply(question),/不能.*溪月号只在星期六开/u);
  assert.match(reply(question,ask,{...answer,value:'童云：溪月号只在周天开。'}),/可以.*溪月号只在周天开/u);
  const train={...ask,value:'章芜：列车松枝号星期几发车？'};
  const service={...answer,value:'童云：松枝号只在周三发车。'};
  assert.match(reply('那礼拜三可以乘坐这趟列车吗？',train,service),/可以.*松枝号只在周三发车/u);
  assert.match(reply('周一能坐松枝号吗？',train,service),/不能.*松枝号只在周三发车/u);
});
test('an ordinary departure, condition, wrong object, clipped, conflicting or superseded passage cannot settle the date',()=>{
  for(const value of [
    '童云：溪月号在星期六开。','童云：听说溪月号只在星期六开。','童云：溪月号不只在星期六开。',
    '童云：溪月号只在星期六开，节假日除外。','童云：溪月号只在星期六开吗？',
    '童云：如果晴天溪月号只在星期六开。','童云：溪月号只在星期六和周日开。',
    '童云：我更正，溪月号只在星期六开。','童云：桂鱼号只在星期六开。',
  ]) assert.equal(reply(question,ask,{...answer,value}),null,value);
  for(const q of ['星期日能坐桂鱼号吗？','那节假日能坐这趟船吗？','请替我订星期日这趟船。','那星期日能坐这趟船吗？帮我订票。'])
    assert.equal(reply(q),null,q);
  assert.equal(reply(question,{...ask,value:'章芜：列车溪月号哪天开？'}),null);
  assert.equal(reply(question,ask,answer,[{id:'x',at:40,value:'阿城：溪月号周日停航。'}]),null);
  assert.equal(reply(question,ask,answer,[{id:'x',at:220,value:'更正，刚才的班期已经作废。'}]),null);
  assert.equal(reply(question,ask,answer,[],[{...answer,value:'童云：溪月号只在周日开。'}]),null);
  assert.equal(reply(question,ask,answer,[],[ask]),null);
});
