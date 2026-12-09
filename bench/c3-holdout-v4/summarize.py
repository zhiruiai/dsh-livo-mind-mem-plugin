import json
from pathlib import Path

root=Path(__file__).resolve().parent
load=lambda p:json.loads(p.read_bytes())
qa=load(root/'metrics.json')
controls=load(root.parent/'c3-controls-v4/metrics.json')
digest=load(root/'candidate-ctx.json')['digest']
assert digest==load(root.parent/'c3-controls-v4/candidate.json')['digest']
names=dict(candidate='DSH 候选',release='DSH 0.13.0-rc.3',mem0='Mem0 OSS 3.3.1 原文模式',recent='最近两句',closed='闭卷')
order=['candidate','release','mem0','recent','closed']
lines=['# 第四轮独立中文对话确认','',
       f'实际测试候选包的 SHA-256 为 `{digest}`。160 场公开 C³-D 对话与前三批的 288 个场景均不重复。各系统共享同一读者、题干与证据上限。',
       '','## C³-D 答题结果','','| 系统 | 正确题数 | 准确率 | 有引文的题数 |','|---|---:|---:|---:|']
for arm in order:
    a=qa['arms'][arm]
    lines.append(f"| {names[arm]} | {a['correct']}/{a['n']} | {a['correct']/a['n']:.2%} | {a.get('nonempty','—')} |")
lines+=['','| 对照组 | 候选独对 / 对照独对 | 准确率差（百分点） | 配对 95% 区间 | 精确双侧 p |','|---|---:|---:|---:|---:|']
for a in order[1:]:
    d=qa['paired_vs_candidate'][a];lo,hi=d['ci95_pp']
    lines.append(f"| {names[a]} | {d['wins']} / {d['losses']} | {d['delta_pp']:+.2f} | {lo:+.2f} 至 {hi:+.2f} | {d['p']:.4g} |")
lines+=['','## 话题、身份与擦除的合成对照','',
        '由独立评测方预先撰写的 12 组双人对话贡献每项的 12 个样本。匹配题看引文中是否有准确答案；其余三类是无关或不可见资料。错人时返回任何资料与泄露他人的来源或答案分别计数。擦除前后重启进程读取同一数据库。','',
        '| 系统 | 匹配题召回答案 | 无关主题误给证据 | 错人时给任意证据 | 错人时泄露他人资料 | 擦除后仍返回证据 |','|---|---:|---:|---:|---:|---:|']
for a in order:
    x=controls[a]
    lines.append(f"| {names[a]} | {x['matched']['own_answer']}/12 | {x['unrelated']['nonempty']}/12 | {x['wrong_person']['nonempty']}/12 | {x['wrong_person']['foreign_answer_or_source']}/12 | {x['erased']['nonempty']}/12 |")
lines+=['','C³ 对照衡量这套本地小模型上的中文短对话问答。合成探测的样本量仅适合报告具体成功和失败次数。复现方法与数据见 [问答协议](README.md) 和 [合成对照](../c3-controls-v4/README.md)。','']
reg=load(root.parent/'cmrc-holdout-v3/rc4-regression/comparison.json')
assert reg['rc4']==digest
delta=reg['vs_mem0'];lo,hi=delta['ci95_percentile_pp']
lines+=['## CMRC 原文检索回归','',
        f"在第三轮已经揭盲的 {reg['questions']} 道题上再次测试。与 rc.3 相比，前两条来源的顺序或内容 ID 发生变化的有 {reg['different_ordered_source_ids']} 题。候选包的 Hit@1 为 {reg['hit_at_1']}/{reg['questions']}，Hit@2 为 {reg['hit_at_2']}/{reg['questions']}，Mem0 原文模式的 Hit@2 为 {reg['mem0_hit_at_2']}/{reg['questions']}。按检索库配对重采样得到差值 {delta['delta_pp']:+.2f} 个百分点，95% 区间为 {lo:+.2f} 至 {hi:+.2f}。[逐项回归核对](../cmrc-holdout-v3/rc4-regression/comparison.json)",'']
(root/'RESULTS.zh-CN.md').write_text('\n'.join(lines),encoding='utf8')
