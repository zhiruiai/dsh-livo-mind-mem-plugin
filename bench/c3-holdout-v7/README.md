# 第七轮中文对话盲评

本轮衡量读者看过检索证据后能否答对公开的 C³-D 中文对话原题。先排除前六轮的 608 个场景和去除空白后相同的整段对话，再按预先固定的哈希顺序选 160 个场景，每场一道原题。另按第二个固定种子取其中 24 场，用于原生 Mem0 自动抽取和远端读者的配对对照。开发与评测使用同一仓库，开发方在候选包封存前未收到本轮题目、金标或分数。公开数据可能已进入读者模型的预训练语料。[预注册协议](protocol.json) · [原始题库与论文](https://github.com/nlpdata/c3)

每个系统按原顺序写入公开对话。检索只使用题干。读者收到相同的问题、选项和提示，并可见至多两条证据，每条最多 160 个 Unicode 字符。插件通过安装包中的写入、选择和引文生成函数运行，每场单独建库。Mem0 使用原生 JavaScript SDK 3.3.1，每场拥有独立的用户标识。原文组逐句传入 `infer:false`，自动抽取组整段传入 `infer:true`，使用 SDK 自带的提示和解析流程。自动抽取和原文组均使用 SDK 的 `search`。插件和 Mem0 共用本地 512 维 BGE。另设只给最近两句和闭卷两个对照。[检索实现](../c3-holdout-v4/retrieve.mjs) · [抽取与传输审计](../c3-mem0-infer-v4/run.mjs)

主指标为对官方正确选项的精确匹配。差值以百分点计，对每组比较使用双侧精确 McNemar 检验和按场景配对的 95% 百分位 bootstrap 区间，重复 10000 次，固定种子 20261209。主比较使用 160 个独立对话。抽取与远端读者只在同一组预定的 24 题上比较，其区间单独计算。此题库衡量短对话问答，没有覆盖生产负载、应用侧授权或跨月记忆。[本地评分](../c3-holdout-v4/score.py) · [子集评分](paired.py)

## 本地 160 场与原生自动抽取结果

| 系统 | 全部 160 场 | 有引文场数 | 预选 24 场 |
|---|---:|---:|---:|
| DSH RC7 | 109/160（68.13%） | 138 | 17/24 |
| DSH RC6 | 109/160（68.13%） | 139 | 16/24 |
| Mem0 OSS 3.3.1 原文写入 | 112/160（70.00%） | 160 | 17/24 |
| Mem0 OSS 3.3.1 原生自动抽取 | — | 24/24 | 17/24 |
| 最近两句 | 111/160（69.38%） | 160 | 15/24 |
| 闭卷 | 57/160（35.63%） | 0 | 6/24 |

在主比较中，15 题只有 RC7 答对，18 题只有 Mem0 原文模式答对，两者都答对 94 题，都答错 33 题。RC7 的准确率差为 −1.88 个百分点，95% 配对区间为 −9.38 至 +5.00，双侧精确检验 p=0.728。与 RC6 相比，RC7 改变了 6 场引文，答题结果一得一失。五组共用的 455 个不同读者请求全部以 stop 结束。RC7、RC6 和 Mem0 原文组分别校验了 190、188 和 648 次向量请求，传输错误数均为零。[成对指标](metrics.json) · [逐题选项](questions.csv) · [证据审计](audit.csv)

按是否返回引文做事后分析，RC7 在有引文的 138 场答对 100 题，Mem0 原文组在相同场景答对 95 题。在 RC7 未返回引文的 22 场，两者分别答对 9 和 17 题，其中 21 场的插件库中已有原话。分组由 RC7 的行为决定，适合定位未召回证据的环节。[分组数据](metrics.json)

在预选的 24 场上，RC7 与 Mem0 默认自动抽取各答对 17 题，其中各有 4 题只有自己答对。准确率差为 0 个百分点，95% 配对区间为 −25.00 至 +25.00，双侧精确检验 p=1.000。Mem0 共保存 54 条记忆，24 场都召回了材料。24 次抽取均以 stop 结束并符合 SDK 结构，87 次向量请求通过，未记录到 SDK 或传输错误。[自动抽取审计](infer/summary.json) · [逐场配对](infer/paired-rows.json)

## 远端读者结果

使用相同的 sodu-prd-medium 读者，RC7 答对 20/24（83.33%），Mem0 原文模式答对 21/24（87.50%）。其中 17 题双方都正确，3 题仅 RC7 正确，4 题仅 Mem0 正确。RC7 的准确率差为 −4.17 个百分点，95% 配对区间为 −25.00 至 +16.67，双侧精确检验 p=1.000。48 份臂内输入合并成 42 个唯一请求，均正常返回合法选项；24 题全部进入分母。该样本尚不足以判定总体优劣。[逐题选项、配对统计和报告摘要](remote-result.json)

本次 RC7 安装包的 SHA-256 为 `1110670aa7e03726e34c0f94d12b56ac02984f6e0228517f4d8bd1e60d5aaf2a`。两臂各自的 160 场检索结果文件 SHA-256 为 `b3ddb231f02451df12e9bbab2fd41757acdc3a360f033e597fd568b9c93b6b64`（RC7）与 `2cf00130ae86e781d502697e66f606967b5b7c1f1aa12bd3fcf1a93cbb99bf41`（Mem0 原文）。

## 复现本地对照

第七轮协议随提交 `143de98` 封存，SHA-256 为 `5271e5175c5fd99f89b76f027896d5f84f39dee2007f2f2263e45a5c5400b974`。预注册的 24 场子集清单 SHA-256 为 `7048046fcef5fe8c84ec8e73546b045b92b26fb1aa2febfeb2a3c93b5f4a2d98`。

在项目根目录执行 `npm ci --prefix bench`。在三个终端分别启动以下服务。模型权重和 llama.cpp b13045 的校验值见第三轮环境记录。读者和抽取器共用同一份 GGUF；抽取器的上下文窗口为 16384，每次最多生成 2048 token。[文件校验值](../c3-holdout-v3/README.md)

```powershell
node bench/embeddings.mjs $modelDir 19872
llama-server -m $readerGguf --host 127.0.0.1 --port 19942 -a qwen-1.5b --device none -ngl 0 --no-op-offload --no-kv-offload -c 8192 -np 1 --threads 6 --threads-batch 8 --no-cont-batching --seed 42 --log-disable --no-cache-prompt --cache-ram 0
llama-server -m $readerGguf --host 127.0.0.1 --port 19945 -a qwen-1.5b --device none -ngl 0 --no-op-offload --no-kv-offload -c 16384 -np 1 --threads 6 --threads-batch 8 --no-cont-batching --seed 42 --log-disable --cache-prompt
```

在第四个终端运行下列命令。输入、金标、子集清单和两个插件安装包均在运行时核验。仓库保留题号、正确选项字母及各系统输出，原题与对话通过脚本从作者数据重建。

```powershell
$env:C3_BENCH_ROUND = '7'
python bench/c3-holdout-v8/download-archives.py
$candidateArchive = 'dist/rc7-final/dsh-mind-mem-plugin-0.13.0-rc.7.tgz'
$candidateSha = (Get-FileHash $candidateArchive -Algorithm SHA256).Hash.ToLowerInvariant()
$rc6 = 'dist/dsh-mind-mem-plugin-0.13.0-rc.6.tgz'
$rc6Sha = 'a4f3ff718919e30a8ebc48aa50512c07d3300b82400f11a8bfd343baafbd1f41'
python bench/c3-holdout-v7/prepare.py
node bench/c3-holdout-v4/retrieve.mjs release $rc6 $rc6Sha
node bench/c3-holdout-v4/retrieve.mjs mem0
node bench/c3-holdout-v4/recent.mjs
node bench/c3-mem0-infer-v4/run.mjs run $rc6 $rc6Sha
node bench/c3-holdout-v4/retrieve.mjs candidate $candidateArchive $candidateSha
node bench/c3-holdout-v4/reader.mjs closed recent release mem0 candidate
node bench/c3-mem0-infer-v4/run.mjs read $rc6 $rc6Sha
python bench/c3-holdout-v4/score.py
python bench/c3-mem0-infer-v4/score.py
```

## 复现远端读者对照

同一批 24 场使用 `sodu-prd-medium` 阅读候选插件和 Mem0 原文组各自返回的引文。客户端在发送前检查引文是否逐条来自公开对话，按请求哈希合并相同输入。读者以 `stop` 结束但最终文本不是一个合法选项字母时，该臂计错。HTTP 错误、超时或未完成的输出会中止评分，跑满全部场景后才能生成完整报告。服务地址、凭据和模型名来自调用方提供的 `BENCH_READER_URL`、`BENCH_READER_KEY` 和 `BENCH_READER_MODEL` 环境变量。缓存保存合法字母或无效标记，输出路径在本机忽略的 `dist` 目录下。

```powershell
$env:C3_BENCH_ROUND = '7'
node bench/c3-holdout-v5/remote-reader.mjs --self-test bench/c3-holdout-v7/candidate-ctx.json $candidateSha
$reportPath = (node bench/c3-holdout-v5/remote-reader.mjs --strict-score bench/c3-holdout-v7/candidate-ctx.json $candidateSha | ConvertFrom-Json).result
python bench/c3-holdout-v7/remote-score.py $reportPath $candidateSha
```
