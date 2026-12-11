import assert from 'node:assert/strict';
import test from 'node:test';
import { dialogueFollowup, recordedDialogueAnswer } from '../lib/answer/recorded-dialogue.js';

const entrance='所以该走哪道门？',work='叶汀是做什么工作的？';
const before='青洛：去手作馆送样品走哪道门？',gate='叶汀：走云杉门。';
const source='叶汀：我靠给陶碗修补裂纹谋生。';
function say(q,lines,change=()=>{}) {
  const query=dialogueFollowup(q);
  if(!query)return null;
  const rows=lines.map((value,i)=>({id:'line-'+i,value,at:100+i}));
  const selected=rows.slice(-2).map(r=>({id:r.id,at:r.at,text:r.value}));
  change(rows,selected);
  return recordedDialogueAnswer(query,selected,rows,200);
}
test('a short entrance follow-up and a named livelihood return only the corresponding speaker’s original utterance',()=>{
  assert.equal(say(entrance,[before,gate]),'叶汀当时说：“走云杉门。”');
  assert.equal(say(entrance,[before,'叶汀：走秋海棠门。']),'叶汀当时说：“走秋海棠门。”');
  assert.equal(say(work,['青洛：我想修好这个茶碗。',source]),'叶汀当时说：“我靠给陶碗修补裂纹谋生。”');
  assert.equal(say(work,[source]),'叶汀当时说：“我靠给陶碗修补裂纹谋生。”');
});
test('ambiguous, retracted, hypothetical, mismatched, sensitive or clipped dialogue never authorizes a reply',()=>{
  for(const [q,lines] of [
    [entrance,[before,'叶汀：走北门或南门。']],[entrance,[before,'叶汀：晴天走云杉门。']],
    [entrance,[before,'叶汀：不走云杉门。']],[entrance,['青洛：你今天几点出门？',gate]],
    [entrance,[before,gate,'我们刚才的话题结束了。']],[entrance,[before,gate,'我收回刚才的说法。']],
    [entrance,['卢幸：走窗棂门。',before,gate]],['那应该走哪道门？并替我进去。',[before,gate]],
    [work,['叶汀：他靠修陶碗谋生。']],[work,['叶汀：我以前靠修陶碗谋生。']],
    [work,['叶汀：我可能靠修陶碗谋生。']],[work,['叶汀：我靠替人转账谋生。']],
    [work,['叶汀：我靠父母的资助生活为生。']],[work,['叶汀：我靠养老金为生。']],
    [work,['叶汀：我靠修茶碗谋生。','他已经改行了。']],
    [work,['叶汀：我靠修茶碗谋生。','叶汀：我靠翻译谋生。']],
    ['许川是做什么工作的？',[source]],['给我叶汀的电话。',[source]],
  ])assert.equal(say(q,lines),null,q+JSON.stringify(lines));
  for(const mutate of [(rows,sel)=>sel.pop(),(rows,sel)=>sel[1].excerpt='云杉门',(rows,sel)=>sel[1].text='叶汀：走桃花门。',
    (rows,sel)=>{rows[1].at=rows[0].at;sel[1].at=rows[0].at;}])
    assert.equal(say(entrance,[before,gate],mutate),null);
});
