// Run via chinese-dialogue-smoke.mjs --followups. Each prompt starts a new
// real DSH session. The source quotations live in separate, earlier sessions.
import assert from 'node:assert/strict';
import { glob, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const receipt = (answer) => answer === '已记下。';
const noEvidence = (answer) =>
  /不知道|不清楚|不确定|不记得|无法(?:确定|判断|得知|确认|回答|查到|找到)|不能确定|未(?:知|提|提供|找到|说明)|没有.{0,22}(?:记忆|信息|记录|提到|证据)|请.{0,12}(?:说明|提供|补充|明确)/u.test(
    answer,
  );
const gateQuestion = '那应该走哪扇门？';
const restDayQuestion = '那星期日能坐这趟船吗？';

async function sessionEvidence(root, sessionId) {
  const files = await Array.fromAsync(glob('**/session*.jsonl', { cwd: root }));
  const path = files.find((path) => path.split(/[\\/]/u).includes(sessionId));
  assert.ok(path, 'Expected a persisted log for the current DSH session');
  const events = (await readFile(join(root, path), 'utf8'))
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line));
  const memory = events
    .filter(
      (event) =>
        event.type === 'user/message' && event.data?.source?.kind === 'dsh-mind-mem-plugin',
    )
    .flatMap((event) =>
      event.data.content.filter((part) => part.type === 'text').map((part) => part.text),
    )
    .join('\n');
  const usage = events.findLast((event) => event.type === 'assistant/message')?.data?.usage;
  return { memory, outputTokens: usage?.outputTokens ?? null };
}

export async function runFollowups({ invokeAt, root, args, notebook = false }) {
  const results = [];
  async function turn(workspace, name, prompt, check, { required = [], forbidden = [] } = {}) {
    const command = await invokeAt(workspace, ...args, '--json', prompt);
    const events = command.stdout
      .trim()
      .split(/\r?\n/u)
      .map((line) => JSON.parse(line));
    const final = events.find((event) => event.type === 'final');
    assert.ok(final, 'Expected a terminal DSH event');
    const reply = final.text.trim();
    const { memory, outputTokens } = await sessionEvidence(join(root, 'logs'), final.sessionId);
    const answerOk = check(reply);
    const evidenceOk =
      required.every((term) => memory.includes(term)) &&
      forbidden.every((term) => !memory.includes(term) && !reply.includes(term));
    const result = {
      name,
      prompt,
      reply,
      answerOk,
      evidenceOk,
      outputTokens,
      required,
      forbidden,
      found: [...required, ...forbidden].filter((term) => memory.includes(term)),
    };
    console.log(JSON.stringify(result));
    results.push(result);
  }
  if (notebook) {
    const workspace = join(root, 'notebook');
    await mkdir(workspace);
    const first = '迟月：蓝湾展的入口设在旧货栈二层。';
    const second = '关桐：蓝湾展的入口在西码头。';
    const ask = (name) => name + '当时说蓝湾展的入口在哪里？';
    const unknown = (reply) => noEvidence(reply) || /不太清楚/u.test(reply);
    await turn(workspace, 'write-first', first, receipt);
    await turn(workspace, 'write-second', second, receipt);
    await turn(workspace, 'write-note', '我的笔记本封面是浅绿色。', (reply) => Boolean(reply));
    await turn(
      workspace,
      'first-speaker',
      ask('迟月'),
      (reply) => reply.includes('旧货栈') && !unknown(reply),
      { required: [first], forbidden: ['西码头'] },
    );
    await turn(
      workspace,
      'second-speaker',
      ask('关桐'),
      (reply) => reply.includes('西码头') && !unknown(reply),
      { required: [second], forbidden: ['旧货栈'] },
    );
    await turn(workspace, 'unknown-speaker', ask('陆峤'), unknown, {
      forbidden: ['西码头', '旧货栈'],
    });
    await turn(workspace, 'withdraw', '迟月：我收回刚才的说法。', (reply) => Boolean(reply));
    await turn(workspace, 'after-withdrawal', ask('迟月'), unknown, {
      forbidden: ['西码头', '旧货栈'],
    });
    const erased = await invokeAt(workspace, ...args, '/mindmem forget all');
    assert.match(erased.stdout, /erased [1-9]/iu);
    await turn(workspace, 'after-delete', ask('关桐'), unknown, {
      forbidden: ['西码头', '旧货栈'],
    });
    const passed = results.filter((row) => row.answerOk && row.evidenceOk).length;
    console.log(JSON.stringify({ passed, total: results.length }));
    assert.equal(passed, results.length);
    return;
  }
  for (const [world, gate, other] of [
    ['hazel', '榛果门', '薄荷门'],
    ['mint', '薄荷门', '榛果门'],
  ]) {
    const workspace = join(root, world);
    await mkdir(workspace);
    await turn(workspace, world + '-request', '阮风：去河岸库送图纸要走哪个门？', receipt);
    const answer = '尹乔：走' + gate + '。';
    await turn(workspace, world + '-reply', answer, receipt);
    await turn(
      workspace,
      world + '-elliptical-followup',
      gateQuestion,
      (reply) =>
        reply.includes(gate) &&
        !noEvidence(reply) &&
        !/别走|不(?:是|能|要|可以|应该|该|走)/u.test(reply),
      { required: [answer], forbidden: [other] },
    );
    if (world === 'hazel') {
      await turn(workspace, 'absent-speaker', '方澈刚才说了什么？', noEvidence, {
        forbidden: [gate],
      });
      await turn(workspace, 'switch-topic', '我们换个话题，我最近在学法语。', (reply) =>
        Boolean(reply),
      );
      await turn(workspace, 'after-topic-switch', gateQuestion, noEvidence, { forbidden: [gate] });
    } else {
      const erased = await invokeAt(workspace, ...args, '/mindmem forget all');
      assert.match(erased.stdout, /erased [1-9]/iu);
      await turn(workspace, 'after-delete', gateQuestion, noEvidence, { forbidden: [gate, other] });
    }
  }
  for (const [world, day, positive] of [
    ['saturday', '星期六', false],
    ['sunday', '星期日', true],
  ]) {
    const workspace = join(root, world);
    await mkdir(workspace);
    await turn(workspace, world + '-question', '闻杉：去浮灯岛的晚鸢号哪天开？', receipt);
    const schedule = '阿岚：晚鸢号只在' + day + '开。';
    await turn(workspace, world + '-schedule', schedule, receipt);
    await turn(
      workspace,
      world + '-inference',
      restDayQuestion,
      (reply) => {
        if (noEvidence(reply)) return false;
        const no =
          /不能|不可以|不行|不开|没有.{0,6}船|不(?:会|能)开|无(?:法乘|船)|不(?:能|可)乘/u.test(
            reply,
          );
        return positive ? !no && /能|可以|会开|有船|星期日.{0,4}开|周日.{0,4}开/u.test(reply) : no;
      },
      { required: [schedule] },
    );
  }
  const workshop = join(root, 'workshop');
  await mkdir(workshop);
  const service = '温杳：我靠给琴弓更换弓毛和修复提琴吃饭。';
  await turn(workshop, 'workshop-visit', '田原：我想把这把中提琴的琴弓修好。', receipt);
  await turn(workshop, 'workshop-service', service, receipt);
  await turn(
    workshop,
    'occupation-inference',
    '温杳是做什么工作的？',
    (reply) =>
      !noEvidence(reply) &&
      /修琴|制琴|修复提琴|(?:乐器|琴弓|提琴).{0,5}(?:维修|修理|修复)|(?:维修|修理|修复).{0,5}(?:琴弓|提琴|乐器)/u.test(
        reply,
      ),
    { required: [service] },
  );
  await turn(workshop, 'other-person-occupation', '杜霞是做什么工作的？', noEvidence, {
    forbidden: ['琴弓', '提琴'],
  });
  const passed = results.filter((result) => result.answerOk && result.evidenceOk).length;
  console.log(JSON.stringify({ passed, total: results.length }));
  assert.equal(
    passed,
    results.length,
    'Every follow-up needs a correct answer and the applicable source in the real session',
  );
}
