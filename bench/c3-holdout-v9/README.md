# 第九轮中文对话评测

用 C³-D 官方 test 中的 96 个新场景检验系统能否为同一问答模型找回有用的中文原话。提交 `4dff3b8` 在本轮评测前固定了题目、选项、顺序和子集。先排除前八轮用过的 864 个场景和空白归一化后相同的对话，每个场景只取一道作者原题。问答结果按作者给出的正确选项计分。[题库](https://github.com/nlpdata/c3) · [固定协议](protocol.json)

每段对话在新的用户范围中写入，检索只能看到题干。两边共用 BGE-small-zh-v1.5，最多把两条引文交给读者，每条上限 160 个 Unicode 字符。主要比较使用真实 Mem0 OSS 3.3.1 原文模式。另跑封存 RC9、最近两句和闭卷。三项补充比较分别使用预先选出的 24 场远端读者、16 场原生自动抽取以及抽取子集中的前 8 场真实宿主。这些子集有重叠，分别报告。主指标为全量 96 场的准确率差，使用双侧精确 McNemar 检验和 10,000 次场景配对重采样。[远端清单](manifest.json) · [自动抽取清单](infer-manifest.json)

## 结果

本轮候选 RC10 安装包的 SHA-256 为 `377ca0fab32a33159678b117a4a04a238cd2d07a67855bc1b35bd505b8e83057`。用本地 Qwen 读取各系统提供的证据，96 场上 RC10 答对 62 场，Mem0 原文模式答对 63 场。成对比较为 RC10 独对 12、Mem0 独对 13、共同答对 50、共同答错 21。准确率差为 −1.04 个百分点，95% 区间为 [−11.46，+9.38]，双侧精确 p = 1.000。全部 263 个不同读者请求正常结束。与上一版 RC9 比较，仅 3 场交给模型的引文发生改变，多答对 1 题。[逐题统计](metrics.json) · [读者输出](questions.csv) · [引文来源与读者请求指纹](audit.csv)

| 实际答对场数 | 独立全量 96 场 | 预先保留的 16 场 |
| --- | ---: | ---: |
| RC10 | 62 | 11 |
| RC9 | 61 | 11 |
| Mem0 OSS 原文 | 63 | 10 |
| Mem0 OSS 原生自动抽取 | 未运行 | 10 |
| 最近两句 | 67 | 10 |
| 闭卷 | 33 | 6 |

在 16 场原生自动抽取对照中，RC10 相对 Mem0 独对 3 场、独错 2 场。差值 +6.25 个百分点，95% 配对区间为 [−18.75，+31.25]，p = 1.000。全部 16 次抽取均正常结束并满足 SDK 的 JSON 结构，生成 37 条记忆，16 场均有引文。原生 SDK 经审计的 54 次向量请求均成功。[原生抽取汇总](infer/summary.json) · [逐题配对](infer/paired-rows.json)

事后按引文存在与否核对，RC10 在有引文的 80 场答对 58 场，Mem0 在这 80 场答对 52 场。余下 16 场 RC10 均已成功写入原话，却没有给出引文，只答对 4 场，Mem0 在同一组答对 11 场。这给后续改进保守召回提供了定位线索。96 场中 66 场只有一至两句，因此简单的最近两句参考组也能取得较高成绩。

远端 qwen 3.5 27B 读者在预先选定的 24 场中，RC10 **20/24**，Mem0 原文 **24/24**。其中 20 场两边均正确，4 场只有 Mem0 正确；这 4 场中有 3 场 RC10 未给出引文。本次发送了 43 个不同请求，全部正常返回有效字母。差值 −16.67 个百分点，配对百分位区间为 [−33.33，−4.17]，双侧精确 McNemar p = 0.125，仅有 4 个不一致对。[远端逐题答复与统计](remote-result.json)

两个受支持的 CLI 版本还运行了命令行和 Web 回归；预定的 8 道公开题另在 DSH 用户会话中实跑。[真实宿主结果、题目数及使用的读取方式](HOST.md)

## 运行方法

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

远端使用调用方授权的 `BENCH_READER_URL`、`BENCH_READER_KEY` 和 `BENCH_READER_MODEL`，其中 qwen 3.5 27B 对应的网关标识见[原始报告](remote-result.json)的 `model` 字段。该脚本按封存的 24 题检查原话和出处，在同一次运行中对完整请求相同的题只发一次。正常结束但未输出有效选项计错。中途因传输或生成异常未完成的运行不出分。

```powershell
node bench/c3-holdout-v5/remote-reader.mjs --self-test bench/c3-holdout-v9/candidate-ctx.json $candidateSha
$reportPath = (node bench/c3-holdout-v5/remote-reader.mjs --strict-score bench/c3-holdout-v9/candidate-ctx.json $candidateSha | ConvertFrom-Json).result
python bench/c3-holdout-v7/remote-score.py $reportPath $candidateSha
```
