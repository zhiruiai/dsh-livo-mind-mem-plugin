"""Render both completed independent Chinese benchmark results in one document."""
import json
from pathlib import Path

root = Path(__file__).resolve().parent
read = lambda p: json.loads(p.read_bytes())
qa = read(root/'metrics.json')
retr = read(root.parent/'cmrc-holdout-v3/metrics.json')
assert read(root/'candidate-ctx.json')['digest'] == retr['arms']['candidate']['artifact']
names = dict(candidate='DSH 候选包',release='DSH 0.13.0-rc.2',mem0='Mem0 OSS 3.3.1 原文模式',recent='原文最近两句',closed='闭卷读者',bm25='字符 BM25')
def show(count,total):
    return f'{count}/{total}（{count/total:.1%}）'
def interval(value):
    return ' 至 '.join(f'{x:+.1f}' for x in value)

lines = [
    '# 独立中文本地对照',
    '',
    '## C³-D 短对话答题',
    '',
    '从官方 test 排除前两批 160 场对话以及规范化后重复的对话，按预定哈希种子取 128 场，每场一道原题。读者为单槽 CPU Qwen2.5-1.5B-Instruct Q5_K_M，参数和提示相同。各检索系统最多提供两条原文，每条最多 160 个 Unicode 字符。',
    '',
    '| 系统 | 答对 | 提供证据的题数 |',
    '|---|---:|---:|',
]
for arm in ('candidate','mem0','release','recent','closed'):
    data=qa['arms'][arm]
    lines.append(f"| {names[arm]} | {show(data['correct'],data['n'])} | {data.get('nonempty','—')} |")
lines += ['', '| 候选包的对照对象 | 候选独对 / 对照独对 | 准确率差（百分点） | 配对 95% 区间（百分点） | 精确双侧 p |','|---|---:|---:|---:|---:|']
for arm,result in qa['paired_vs_candidate'].items():
    lines.append(f"| {names[arm]} | {result['wins']} / {result['losses']} | {result['delta_pp']:+.2f} | {interval(result['ci95_pp'])} | {result['p']:.4g} |")
empty=qa['subsets']['candidate_without_evidence']
present=qa['subsets']['candidate_with_evidence']
lines += [
    '',
    f"候选包在 {empty['n']} 场没有提供证据，读者答对 {empty['correct']['candidate']} 场，Mem0 原文模式在同组答对 {empty['correct']['mem0']} 场。这 {qa['arms']['candidate']['empty_with_stored_observation']} 场均有已存的可见对话观察。在候选包提供证据的 {present['n']} 场，两套系统分别答对 {present['correct']['candidate']} 场和 {present['correct']['mem0']} 场。",
    '',
    '按场景配对重采样 10,000 次，检验使用双侧精确 McNemar。原文最近两句为补充对照。公开试题可能已进入底座模型的预训练。',
    '',
    '## CMRC 2018 来源句检索',
    '',
    '从官方 dev 按预定规则排除历史样本。128 篇新文章组成 16 个独立的八篇检索库，共有 1,449 条原句。475 题有完整落在同一句内的准确标注，另两题按事前规则排除。',
    '',
    '| 系统 | Hit@2 | Hit@1 |',
    '|---|---:|---:|',
]
for arm in ('candidate','mem0','release','bm25'):
    data=retr['arms'][arm]
    lines.append(f"| {names[arm]} | {show(data['hit_at_2'],retr['questions'])} | {show(data['hit_at_1'],retr['questions'])} |")
lines += ['', '| 候选包的对照对象 | 候选独中 / 对照独中 | Hit@2 差（百分点） | 配对 95% 区间（百分点） |','|---|---:|---:|---:|']
for arm,levels in retr['candidate_deltas'].items():
    x=levels['hit_at_2']
    lines.append(f"| {names[arm]} | {x['wins']} / {x['losses']} | {x['delta_pp']:+.2f} | {interval(x['ci95_percentile_pp'])} |")
c=retr['arms']['candidate']
lines += [
    '',
    f"候选包有 {retr['questions']-c['hit_at_2']} 题的前两条证据没有命中标注句。其中 {c['top2_miss_with_gold_in_visible_observations']} 题的可见观察中有标注句，{c['top2_miss_with_gold_absent_from_visible_observations']} 题的可见观察缺少标注句。",
    '',
    '区间按完整检索库配对重采样 10,000 次。BM25 是补充的同预算词项检索对照。此指标衡量返回的原文证据句是否覆盖标注，阅读理解答案本身需要另行评测。',
    '',
    '## 复核',
    '',
    f"候选 tar 包 SHA-256 为 `{retr['arms']['candidate']['artifact']}`。两组都通过本地 BGE-small-zh-v1.5 取向量，每个实际返回批次均验证结果数、索引、512 维和有限非零值。Mem0 使用单用户独立范围，关闭 LLM 写入抽取。复现实验、逐题记录及统计见 [C³-D](README.md) 和 [CMRC](../cmrc-holdout-v3/README.md)。",
    '',
]
(root/'RESULTS.zh-CN.md').write_text('\n'.join(lines),encoding='utf8')
