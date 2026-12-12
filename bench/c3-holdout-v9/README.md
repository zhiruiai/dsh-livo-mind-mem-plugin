# 第九轮中文对话评测

用 C³-D 官方 test 中的 96 个新场景检验系统能否为同一问答模型找回有用的中文原话。提交 `4dff3b8` 在本轮评测前固定了题目、选项、顺序和子集。先排除前八轮用过的 864 个场景和空白归一化后相同的对话，每个场景只取一道作者原题。问答结果按作者给出的正确选项计分。[题库](https://github.com/nlpdata/c3) · [固定协议](protocol.json)

每段对话在新的用户范围中写入，检索只能看到题干。两边共用 BGE-small-zh-v1.5，最多把两条引文交给读者，每条上限 160 个 Unicode 字符。主要比较使用真实 Mem0 OSS 3.3.1 原文模式。另跑封存 RC9、最近两句和闭卷。三项补充比较分别使用预先选出的 24 场远端读者、16 场原生自动抽取以及抽取子集中的前 8 场真实宿主。这些子集有重叠，分别报告。主指标为全量 96 场的准确率差，使用双侧精确 McNemar 检验和 10,000 次场景配对重采样。[远端清单](manifest.json) · [自动抽取清单](infer-manifest.json)

## 本地复现

按第七轮指南用同一份 Qwen2.5-1.5B-Instruct Q5_K_M 权重启动本地读者和抽取器，分别监听 19942 和 19945，中文 BGE 监听 19872。以下命令在仓库根目录执行。将 `$archive` 指向待测插件包。[运行环境](../c3-holdout-v7/README.md)

```powershell
npm ci --prefix bench
python bench/c3-holdout-v8/download-archives.py
python bench/c3-holdout-v9/prepare.py
$env:C3_BENCH_ROUND = '9'
$rc9 = 'dist/rc9-final/dsh-mind-mem-plugin-0.13.0-rc.9.tgz'
$rc9Sha = '53d199086930966d049c0f7969552892113999e0956f9e41ee3b13f2a94fad59'
$candidateSha = (Get-FileHash $archive).Hash.ToLowerInvariant()
node bench/c3-holdout-v4/retrieve.mjs release $rc9 $rc9Sha
node bench/c3-holdout-v4/retrieve.mjs mem0
node bench/c3-holdout-v4/recent.mjs
node bench/c3-mem0-infer-v4/run.mjs run $rc9 $rc9Sha
node bench/c3-holdout-v4/retrieve.mjs candidate $archive $candidateSha
node bench/c3-holdout-v4/reader.mjs closed recent release mem0 candidate
python bench/c3-holdout-v4/score.py
node bench/c3-mem0-infer-v4/run.mjs read $rc9 $rc9Sha
python bench/c3-mem0-infer-v4/score.py
```

远端使用调用方授权的 `BENCH_READER_URL`、`BENCH_READER_KEY` 和 `BENCH_READER_MODEL=sodu-prd-medium`。该脚本按封存的 24 题检查原话和出处，在同一次运行中对完整请求相同的题只发一次。正常结束但未输出有效选项计错。中途因传输或生成异常未完成的运行不出分。

```powershell
node bench/c3-holdout-v5/remote-reader.mjs --self-test bench/c3-holdout-v9/candidate-ctx.json $candidateSha
$reportPath = (node bench/c3-holdout-v5/remote-reader.mjs --strict-score bench/c3-holdout-v9/candidate-ctx.json $candidateSha | ConvertFrom-Json).result
python bench/c3-holdout-v7/remote-score.py $reportPath $candidateSha
```
