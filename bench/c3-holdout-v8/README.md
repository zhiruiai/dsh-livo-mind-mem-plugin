# 第八轮 C³-D 中文短对话盲评

在提交 `db9c098` 中封存 96 场来自 C³-D 官方 test 的新对话。抽样按固定 SHA-256 顺序进行，每场一道官方选择题，同时排除前七轮用过的 768 个场景和去除空白后相同的整段文字。协议 SHA-256 为 `8fdd060087003d8d1e419172e75b9eb02554acaf00c252b9df5f4d602f0d323e`。另按固定种子预抽其中 32 场供 qwen 3.5 27B 阅读。[协议](protocol.json) · [抽样程序](prepare.py) · [远端子集清单](manifest.json) · [作者数据](https://github.com/nlpdata/c3)

主比较使用 96 场，比较 RC8 和 Mem0 OSS 3.3.1 原文写入。参考组为封存的 RC7、最近两句及闭卷。每场独立存入原始发言，检索只见题干，两臂使用本地中文 BGE，读者最多见两条证据，每条至多 160 个 Unicode 字符。插件通过已打包的引擎、选择与引文生成函数运行。Mem0 使用原生 JavaScript SDK 的 `add(infer:false)` 与 `search`。准确率按 C³ 原始金标选项精确匹配。报告场景配对的双侧精确 McNemar 检验和 95% bootstrap 百分位区间，重采样一万次，种子 20261209。前一轮另有 Mem0 默认抽取的 24 场独立对照。[环境、服务与模型校验值](../c3-holdout-v3/README.md) · [第七轮](../c3-holdout-v7/README.md)

## 96 场本地读者

| 系统 | 答对题数 | 提供引文的场数 |
|---|---:|---:|
| DSH RC8 | 74/96（77.08%） | 91 |
| DSH RC7 | 75/96（78.13%） | 92 |
| Mem0 OSS 3.3.1 原文写入 | 71/96（73.96%） | 96 |
| 最近两句 | 74/96（77.08%） | 96 |
| 闭卷 | 31/96（32.29%） | 0 |

本地 Qwen 读者在 66 场上两臂都答对，8 场只有 RC8 答对，5 场只有 Mem0 原文组答对，17 场两臂都答错。准确率差为 +3.13 个百分点，95% 配对区间为 −4.17 至 +10.42，双侧精确检验 p=0.581。RC8 相对 RC7 改变了一道题的引文，读者由正确变为错误。五臂共有 270 个不同的读者请求，均正常结束。RC8、RC7、Mem0 原文组分别核验了 108、109、406 次向量请求，传输错误数均为零。[成对指标](metrics.json) · [逐题选项](questions.csv) · [证据来源](audit.csv)

复核最终 RC9 包时，从空库写入相同场景，再为每道题重建完整请求。96 道题的引文、来源与整行审计字段、完整读者请求哈希均与 RC8 相同，因此本地直接复用了这 96 道题各自的原始选项，答对 74/96。RC9 此次检索的 108 次向量请求全部成功。[RC9 逐题请求哈希与核验](rc9-verification.json)

## 32 场远端读者

同一 qwen 3.5 27B 读者在 RC8 引文上答对 29/32（90.63%），在 Mem0 原文引文上答对 27/32（84.38%）。25 题双方都答对，4 题只有 RC8 答对，2 题只有 Mem0 答对，1 题双方都答错。准确率差为 +6.25 个百分点，95% 配对区间为 −9.38 至 +21.88，双侧精确检验 p=0.688。64 份臂内输入合并为 56 个唯一请求，均正常返回合法选项。该样本中的点估计偏向 RC8，区间仍包含 Mem0 占优的可能。[配对结果与逐题选项](remote-result.json)

评测安装包 SHA-256 为 `01a6ea4c57d733321fa84bf2dd3f3cd29ad0f28f3d65c4aaaddc34fa06b8ca39`。候选插件和 Mem0 原文的检索文件 SHA-256 分别为 `fd9820095a49b90302b77e9626563ae25afb03c97fa7bf3309b81714fb76e0be` 和 `ad5c2d1d9b52659b604b337b5635b7c5d9a0b884f8c20c0f06a5a62bb12ec632`。

RC9 发布包 SHA-256 为 `53d199086930966d049c0f7969552892113999e0956f9e41ee3b13f2a94fad59`。在同一组题目上对 RC9 另发 56 个远端请求，缓存命中数为零。RC9 和 Mem0 原文组分别答对 29 和 27 题，同样是 4 胜 2 负。这里重复了同一批场景，统计分母仍为 32。[RC9 单独的远端报告](rc9-remote-result.json)

## 复现

在仓库根目录执行 `npm ci --prefix bench`，按第三轮说明启动 19872 的 BGE 和 19942 的单槽 CPU Qwen2.5-1.5B-Instruct Q5_K_M 读者。`$candidateArchive` 和 `$candidateSha` 对应待测安装包。

```powershell
$env:C3_BENCH_ROUND = '8'
python bench/c3-holdout-v8/download-archives.py
$candidateArchive = 'dist/rc8-final/dsh-mind-mem-plugin-0.13.0-rc.8.tgz'
$candidateSha = (Get-FileHash $candidateArchive -Algorithm SHA256).Hash.ToLowerInvariant()
$rc7 = 'dist/rc7-final/dsh-mind-mem-plugin-0.13.0-rc.7.tgz'
$rc7Sha = '1110670aa7e03726e34c0f94d12b56ac02984f6e0228517f4d8bd1e60d5aaf2a'
python bench/c3-holdout-v8/prepare.py
node bench/c3-holdout-v4/retrieve.mjs release $rc7 $rc7Sha
node bench/c3-holdout-v4/retrieve.mjs mem0
node bench/c3-holdout-v4/recent.mjs
node bench/c3-holdout-v4/retrieve.mjs candidate $candidateArchive $candidateSha
node bench/c3-holdout-v4/reader.mjs closed recent release mem0 candidate
python bench/c3-holdout-v4/score.py
```

远端严格评分在固定的 32 场比较 RC8 与 Mem0 原文组。脚本逐片段核验材料来自公开对话，相同模型输入只请求一次，正常结束却未给一个合法选项的该臂按答错处理。传输或生成未完成会中止本次评分。调用方通过 `BENCH_READER_URL`、`BENCH_READER_KEY` 和 `BENCH_READER_MODEL` 提供授权的服务地址、凭据和模型。复测 qwen 3.5 27B 时，模型标识须与[原始报告](remote-result.json)的 `model` 字段一致。自测使用本机回环服务。

```powershell
$env:C3_BENCH_ROUND = '8'
node bench/c3-holdout-v5/remote-reader.mjs --self-test bench/c3-holdout-v8/candidate-ctx.json $candidateSha
$reportPath = (node bench/c3-holdout-v5/remote-reader.mjs --strict-score bench/c3-holdout-v8/candidate-ctx.json $candidateSha | ConvertFrom-Json).result
python bench/c3-holdout-v7/remote-score.py $reportPath $candidateSha
```

复核 RC9 时，先跑完上述 RC8 本地对照，再运行 `python bench/c3-holdout-v8/verify-rc9.py dist/rc9-final/dsh-mind-mem-plugin-0.13.0-rc.9.tgz`。程序在 `dist/c3-rc9-v8-verify` 从空库产生新的引文，逐题对比完整读者请求的 SHA-256，并重新评分。远端复跑可将 `--strict-score` 的输入改为该目录内的 `candidate-ctx.json`，传入 RC9 包哈希。调用远端评分程序时额外传入 `--candidate-context dist/c3-rc9-v8-verify/candidate-ctx.json --output bench/c3-holdout-v8/rc9-remote-result.json`。
