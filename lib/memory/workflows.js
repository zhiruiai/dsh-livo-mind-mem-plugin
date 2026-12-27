import { randomBytes } from 'node:crypto';
import { sensitiveBoundaryInput } from '../language/boundaries.js';
import { hasWorkflows, workflowSchema } from './schema.js';
const error = (text) => ({ kind: 'error', text });
const success = (text) => ({ kind: 'success', text });
const usage = '用法 /mindmem flow set 名称 = 第一步 > 第二步，或 flow list、show、start、pass、fail、cancel、accept、undo、forget。';
const valid = (s) => s.length > 0 && s.length <= 80 && !sensitiveBoundaryInput(s);
function parse(text) {
    if (text.length > 1100 || /[\p{C}\p{Zl}\p{Zp}]/u.test(text))
        return;
    const [head, body] = text.split(/ *=(.*)/u);
    const [prefix, op, name, ticket, index, extra] = head.split(/ +/u);
    if (prefix !== 'flow' || extra || !/^[\p{L}\p{N}_-]{1,32}$/u.test(name ?? '') || !valid(name))
        return;
    if (op === 'set' && !ticket && body) {
        const steps = body.split('>').map((s) => s.trim());
        if (steps.length >= 2 && steps.length <= 12 && steps.every(valid))
            return { op, name, steps };
    }
    else if (ticket && /^[a-f0-9]{16}$/u.test(ticket)) {
        if ((op === 'pass' || op === 'cancel') && !index && body === undefined)
            return { op, name, ticket };
        const note = body?.trim();
        if (op === 'fail' && /^(?:[1-9]|1[0-2])$/u.test(index) && (note === undefined || valid(note)))
            return { op, name, ticket, step: Number(index), note };
    }
    else if (!ticket &&
        body === undefined &&
        ['show', 'start', 'accept', 'undo', 'forget'].includes(op)) {
        return { op, name };
    }
}
function render(name, flow) {
    const { steps, run, outcomes, trial, checks } = flow;
    const lines = [
        name + (run ? ' · 运行号 ' + run : ''),
        `最近 ${outcomes.length} 次运行，成功 ${outcomes.filter((x) => !x).length} 次`,
    ];
    steps.forEach((label, i) => {
        const step = i + 1;
        const failures = outcomes.filter((x) => x === step).length;
        if (failures)
            lines.push(`  提醒 · 第 ${step} 步曾失败 ${failures} 次`);
        lines.push(`${step}. ${label}`);
        if (trial?.step === step)
            lines.push(`  试用 · ${trial.note}（连续成功 ${trial.passes}/2）`);
        else if (checks[step])
            lines.push('  已采纳 · ' + checks[step]);
    });
    if (run)
        lines.push(`/mindmem flow pass ${name} ${run}\n/mindmem flow fail ${name} ${run} 步号 [= 改进建议]\n/mindmem flow cancel ${name} ${run}`);
    else if (trial?.passes === 2)
        lines.push(`可采纳 /mindmem flow accept ${name}`);
    else
        lines.push(`下一次 /mindmem flow start ${name}`);
    return success(lines.join('\n'));
}
// Invoked only within the owner's write transaction. Keep replay IDs but
// remove command fingerprints together with their workflow.
export function eraseWorkflows(db, scope, at, name, key = '*') {
    if (!hasWorkflows(db))
        return 0;
    const count = Number(db
        .prepare('DELETE FROM mem_workflows WHERE role=? AND subject=? AND recorded<=? AND (? IS NULL OR name=?)')
        .run(...scope, at, name ?? null, name ?? null).changes);
    if (count)
        db.prepare('UPDATE mem_receipts SET digest=NULL WHERE role=? AND subject=? AND digest GLOB ?').run(...scope, 'flow/' + key + '/*');
    return count;
}
export function workflowCommand(db, scope, text, at, keyFor, claim) {
    const exists = hasWorkflows(db);
    if (text === 'flow list') {
        const rows = exists
            ? db
                .prepare('SELECT name FROM mem_workflows WHERE role=? AND subject=? ORDER BY name')
                .all(...scope)
            : [];
        return success(rows.map((r) => r.name).join('\n') || '暂无流程。');
    }
    const cmd = parse(text);
    if (!cmd)
        return error(usage);
    const { op, name } = cmd;
    const key = keyFor(name);
    if (op !== 'show' && !claim(key))
        return success('命令已处理，未重复执行。');
    const row = exists
        ? db
            .prepare('SELECT recorded,payload FROM mem_workflows WHERE role=? AND subject=? AND name=?')
            .get(...scope, name)
        : undefined;
    if (!row && op !== 'set')
        return error('未找到流程。');
    if (op === 'show')
        return render(name, JSON.parse(String(row.payload)));
    const cutoff = db
        .prepare("SELECT MAX(cutoff) AS t FROM mem_erasures WHERE role=? AND subject=? AND key_hash IN ('',?)")
        .get(...scope, key).t;
    if ((cutoff !== null && Number(cutoff) >= at) || (row && Number(row.recorded) > at))
        return error('操作时间早于最新记录，请重试。');
    if (op === 'forget') {
        eraseWorkflows(db, scope, at, name, key);
        db.prepare(`INSERT INTO mem_erasures VALUES(?,?,?,?) ON CONFLICT(role,subject,key_hash)
      DO UPDATE SET cutoff=MAX(cutoff,excluded.cutoff)`).run(...scope, key, at);
        return success('流程及其运行记录已删除。');
    }
    let flow;
    if (cmd.steps) {
        if (row)
            return error('同名流程已存在。');
        if (!exists)
            db.exec(workflowSchema);
        const count = db
            .prepare('SELECT count(*) AS n FROM mem_workflows WHERE role=? AND subject=?')
            .get(...scope).n;
        if (Number(count) >= 64)
            return error('最多保存 64 个流程。');
        flow = { steps: cmd.steps, outcomes: [], checks: {}, undo: [] };
    }
    else {
        flow = JSON.parse(String(row.payload));
        const { trial, run } = flow;
        if (op === 'start') {
            if (run)
                return render(name, flow);
            flow.run = randomBytes(8).toString('hex');
        }
        else if (cmd.ticket) {
            if (cmd.ticket !== run)
                return error('运行号无效或已结束。');
            if (cmd.step && cmd.step > flow.steps.length)
                return error('步骤不存在。');
            delete flow.run;
            if (op !== 'cancel') {
                flow.outcomes = [...flow.outcomes.slice(-11), cmd.step ?? 0];
                if (trial)
                    trial.passes = cmd.step ? 0 : Math.min(2, trial.passes + 1);
                if (cmd.step && cmd.note)
                    flow.trial = { step: cmd.step, note: cmd.note, passes: 0 };
            }
        }
        else {
            if (run)
                return error('请先结束当前运行。');
            if (op === 'accept') {
                if (trial?.passes !== 2)
                    return error('同一条改进建议需连续两次试用成功。');
                flow.undo.push([trial.step, flow.checks[trial.step] ?? null]);
                if (flow.undo.length > 8)
                    flow.undo.shift();
                flow.checks[trial.step] = trial.note;
            }
            else if (!trial) {
                const previous = flow.undo.pop();
                if (!previous)
                    return error('没有可撤回的改进。');
                const [step, note] = previous;
                if (note)
                    flow.checks[step] = note;
                else
                    delete flow.checks[step];
            }
            delete flow.trial;
        }
    }
    db.prepare(`INSERT INTO mem_workflows VALUES(?,?,?,?,?) ON CONFLICT(role,subject,name)
    DO UPDATE SET recorded=excluded.recorded,payload=excluded.payload`).run(...scope, name, at, JSON.stringify(flow));
    return render(name, flow);
}
