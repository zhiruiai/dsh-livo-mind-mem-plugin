# 第十轮中文对话评测

第九轮用于定位修复后，另从 C³-D 官方 test 开辟独立验证样本。按原场景编号和去除空白后的全文去重，排除前九轮的 960 个场景，共剩 667 段不同对话。提交 `d13d65b` 在候选包封存前按固定哈希顺序取其中 96 场，每场只取一道原题。另按两个固定种子选 24 场作远端读者对照、16 场作原生 Mem0 自动抽取对照，后者中的前 8 场用于补充宿主实测。各子集不合并。[抽样程序](prepare.py) · [题目与子集摘要](protocol.json) · [官方语料](https://github.com/nlpdata/c3)

两臂只用题干检索。共同使用 BGE-small-zh-v1.5 和每题两条引文、每条最多 160 个 Unicode 字符的预算。主要指标为同一台 Qwen2.5-1.5B-Instruct Q5_K_M 读者在所有 96 题上的正确选项数，对照组为 Mem0 OSS 3.3.1 原文模式。参考组为 RC10、最近两句及闭卷。差值用双侧精确 McNemar 和按场景配对重采样 10,000 次的 95% 区间表达。另在 16 题使用原生 SDK 默认抽取、写入和检索流程；在 24 题另换 qwen 3.5 27B 读者，保留相同证据口径。[远端子集](manifest.json) · [自动抽取子集](infer-manifest.json)

## 预注册本地结果

独立的 96 场上，RC11 答对 76 场，Mem0 原文答对 70 场。RC11 独对 11 场，Mem0 独对 5 场，共同答对 65 场，共同答错 15 场。差值为 +6.25 个百分点，95% 配对区间为 [−2.08，+14.58]，双侧精确 p = 0.210。封存的 RC10 与 RC11 在这 96 场返回相同引文，问答正确率相同，因此本轮主指标没有测到新版本带来的额外增益。[逐组结果](metrics.json) · [逐题输出](questions.csv) · [检索证据与请求摘要](audit.csv)

| 系统 | 全部 96 场 | 预注册自动抽取子集 16 场 |
| --- | ---: | ---: |
| RC11 | 76 | 13 |
| RC10 | 76 | 13 |
| Mem0 OSS 原文 | 70 | 12 |
| 最近两句 | 75 | 12 |
| 闭卷 | 35 | 5 |

在 16 场的预注册原生自动抽取对照中，RC11 答对 13 场，Mem0 答对 9 场。RC11 独对 5 场、Mem0 独对 1 场，差值 +25 个百分点，95% 配对区间 [0，+50]，p = 0.219。16 次抽取均正常结束且返回符合 SDK 结构的 JSON，写入 39 条记忆，16 场都有检索结果。[抽取审计](infer/summary.json) · [逐题配对](infer/paired-rows.json)

全量场景中有 60 场仅含一至两句对话。事后按长度检查，这 60 场 RC11 与 Mem0 原文分别答对 49、50 场，其余 36 场分别答对 27、20 场。RC11 的 9 场空引文都有已存原话，RC11 与 Mem0 原文在该组均答对 5 场。题目测量的是短中文对话中的证据召回与选择题作答。[分组统计](metrics.json)

候选安装包 SHA-256 为 `ef0d23eede0c2ffbeb7abc6392b50cd2da55136cfb0c1b2d37cb800aa89891e4`。

## 发布时序与敏感性检查

协议在 `d13d65b` 固定全部 96 个场景。随后 `0e5a2ff` 提交了其中 8 场的 RC10 宿主结果，早于 RC11 最后一处运行时代码提交 `ebccb11`。这份参照逐题列出作答是否正确，以及选项字母的 SHA-256。逐一计算选项字母的哈希，就能直接还原 8 场中 7 场的金标。预注册全量结果保留。下表是事后排除这 8 场后，使用同一模型、引文和判分规则重新汇总的结果。记录能证明这些信息当时可见，无法据此判断开发者是否读取。[原始参照提交](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/commit/0e5a2ff) · [复算程序](sensitivity.py) · [完整计数与区间](sensitivity.json)

| 去除提前出分场景后的比较 | 余下场景 | RC11 | Mem0 | RC11 独对 / Mem0 独对 | 差值的 95% 配对区间（百分点） |
| --- | ---: | ---: | ---: | ---: | --- |
| 本地 Qwen 对原文检索，移除 8 场 | 88 | 69 | 64 | 10 / 5 | −2.27 至 +14.77 |
| qwen 3.5 27B 对原文检索，移除重叠 3 场 | 21 | 17 | 18 | 1 / 2 | −19.05 至 +9.52 |
| 预注册本地自动抽取，移除重叠 8 场 | 8 | 6 | 4 | 3 / 1 | −25.00 至 +75.00 |
| 补充的全量本地自动抽取，移除 8 场 | 88 | 69 | 61 | 16 / 8 | −2.27 至 +19.32 |

四组双侧精确 McNemar 检验的 p 值分别为 0.302、1.000、0.625 和 0.152。在完整 Git 仓库运行 `python bench/c3-holdout-v10/sensitivity.py` 可复算。脚本只读取已提交的结果与提交历史。

## 更换读者后的结果

将预注册 24 场的实际检索证据交给 qwen 3.5 27B，RC11 答对 20/24，Mem0 原文答对 21/24。RC11 独对 1 场、Mem0 独对 2 场，共同答对 19 场，共同答错 2 场。差值为 −4.17 个百分点，95% 配对区间为 [−16.67，+8.33]，p = 1.000。42 个不同请求均完成，其中一次候选侧回复未按指定格式返回单个选项，按事前规则记错。[远端逐题结果](remote-result.json) · [真实 DeepSeek Harness 安装与会话对照](HOST.md)

## 补充的 96 场默认抽取对照

在候选包封存和查看该轮正确率之前，追加同一批全部 96 场的 Mem0 OSS `infer:true` 对照。已完成的预注册 16 场逐条复用原始 SDK 记录，其余 80 场以相同模型、输入、SDK 参数和独立用户范围执行，进度按场景保存。最终逐题与相同的候选包输出配对。成功写入且检索为空时向读者提供空上下文，SDK 抛错的场景记错，读取或模型服务中断时标记整轮未完成。报告同时给出抽取格式、SDK 错误、实际非空证据数及配对区间。原文对照仍是预注册主要指标。

全量 96 场上，RC11 答对 76 场，Mem0 默认抽取答对 66 场，分别为 79.17% 和 68.75%。RC11 独对 18 场，Mem0 独对 8 场，共同答对 58 场、共同答错 12 场。差值 +10.42 个百分点，95% 配对区间为 [0.00，+20.83]，双侧精确 p = 0.076。区间包含零。Mem0 的 96 次写入与搜索均执行完毕，共存 243 条记忆，95 场找到证据。96 次模型抽取中，94 次返回符合 SDK 结构的 JSON，一次结构较宽松，一次 JSON 无效。95 次正常结束，一次达到 2,048 个生成 token 的上限。329 次向量请求成功。使用相同本地读者逐题验证全部请求摘要，16 条前期记录由运行时固定本地模型名，其余 80 条另含模型名审计字段。[完整抽取统计与逐题请求摘要](default96.json)

## RC12 封包复核

RC12 使用同一批题验证宿主输出修正。将安装包 `e0be6bf2e00f3dac688b3927c05333fac8b9aa4f329b59b90bc315c68e407443` 解包后，从每个场景的空库重新写入并检索，实际发出 116 个成功的向量请求。全部 96 场的来源、引文、决策和写入统计与 RC11 一致。96 个本地候选读者请求逐题具有相同的 SHA-256，因此复用原始读者选项；重新配对得到对 Mem0 原文 76 比 70、对默认抽取 76 比 66，预注册的 16 场默认抽取为 13 比 9。该复核使用同一批数据。[逐场核验报告](verification.json) · [复核程序](verify-rc12.py)

远端 24 场两臂共 48 个请求体均与 RC11 逐字节相同。另向 qwen 3.5 27B 网关重新发送全部 42 个不同请求，跨运行缓存命中为零。RC12 实际答对 20/24，Mem0 原文 21/24，候选侧一次格式无效按错。成对结果为候选独对 1、Mem0 独对 2，差值 −4.17 个百分点，95% 配对区间为 [−16.67，+8.33]，双侧精确 p = 1.000。[RC12 独立网关实跑](rc12-remote-result.json)

## RC13 封包复核

RC13 再次从 96 个空库写入并检索。与 RC12 逐题相比，全部 96 条检索审计记录及本地读者请求相同，116 次向量请求成功。沿用各题相同请求的原始本地回答，RC13 为 76/96，Mem0 原文为 70/96，Mem0 默认自动抽取为 66/96。此前的 16 题默认抽取子集仍为 13 比 9。这组对照复核了宿主修复前后的检索行为，未增加独立样本数。[RC13 逐题核验](rc13-verification.json)

在预先选定的 24 题上，两个系统的 48 个远端请求体也均与 RC12 相同。用 RC13 重新向 qwen 3.5 27B 网关发送 42 个不同请求，缓存命中 0 次。RC13 答对 20/24，Mem0 原文答对 21/24。RC13 一次未按要求返回单个选项，按错计。成对差值 −4.17 个百分点，95% 区间 [−16.67，+8.33]，p = 1.000。安装包 SHA-256 为 `79c380340d1ae65c265c7882a264888530d648e9cc74fb96e561fc6f0adbcabc`。[RC13 独立网关实跑](rc13-remote-result.json)

## 复跑

使用第九轮的公共检索和评分工具。在仓库根目录安装 `bench` 依赖，按第七轮说明启动监听 19872 的中文 BGE、19942 的本地读者和 19945 的本地抽取器。将 `$archive` 和 `$rc10` 分别指向待评估的候选包和 RC10 封存包。[模型与工具版本](../c3-holdout-v7/README.md)

```powershell
$env:C3_BENCH_ROUND = '10'
python bench/c3-holdout-v10/prepare.py
$candidateSha = (Get-FileHash $archive).Hash.ToLowerInvariant()
$rc10Sha = '377ca0fab32a33159678b117a4a04a238cd2d07a67855bc1b35bd505b8e83057'
node bench/c3-holdout-v4/retrieve.mjs release $rc10 $rc10Sha
node bench/c3-holdout-v4/retrieve.mjs mem0
node bench/c3-holdout-v4/recent.mjs
node bench/c3-mem0-infer-v4/run.mjs run $rc10 $rc10Sha
node bench/c3-holdout-v4/retrieve.mjs candidate $archive $candidateSha
node bench/c3-holdout-v4/reader.mjs closed recent release mem0 candidate
python bench/c3-holdout-v4/score.py
node bench/c3-mem0-infer-v4/run.mjs read $rc10 $rc10Sha
python bench/c3-mem0-infer-v4/score.py
node bench/c3-mem0-infer-v4/run.mjs run $rc10 $rc10Sha --all-local
node bench/c3-mem0-infer-v4/run.mjs read $rc10 $rc10Sha --all-local
python bench/c3-holdout-v10/score-default.py $candidateSha
```

远端读者的 URL、凭证和模型名分别由环境变量 `BENCH_READER_URL`、`BENCH_READER_KEY` 和 `BENCH_READER_MODEL` 提供。复测 qwen 3.5 27B 时，请使用[原始报告](remote-result.json)的 `model` 字段作为网关标识。向远端只发送公开题目、选项和两臂已核验的原始引文，不发送私人聊天。

```powershell
node bench/c3-holdout-v5/remote-reader.mjs --self-test bench/c3-holdout-v10/candidate-ctx.json $candidateSha
$reportPath = (node bench/c3-holdout-v5/remote-reader.mjs --strict-score bench/c3-holdout-v10/candidate-ctx.json $candidateSha | ConvertFrom-Json).result
python bench/c3-holdout-v7/remote-score.py $reportPath $candidateSha
```

复核 RC12 时，前述 `$archive` 使用 RC11，另将 `$rc12` 指向 RC12 安装包。保留前述 RC11 原始远端响应目录及本地抽取进度，以便逐项检查原始请求。单独的工作目录用于 RC12 写入与检索。

```powershell
$rc12Sha = 'e0be6bf2e00f3dac688b3927c05333fac8b9aa4f329b59b90bc315c68e407443'
python bench/c3-holdout-v10/verify-rc12.py $rc12 $rc12Sha --retrieve-only
$rc12Context = 'dist/c3-rc12-v10-verify/candidate-ctx.json'
$rc12Run = (node bench/c3-holdout-v5/remote-reader.mjs --strict-score $rc12Context $rc12Sha | ConvertFrom-Json).result
python bench/c3-holdout-v7/remote-score.py $rc12Run $rc12Sha --candidate-context $rc12Context --output bench/c3-holdout-v10/rc12-remote-result.json
python bench/c3-holdout-v10/verify-rc12.py $rc12 $rc12Sha --new-remote-report $rc12Run
```

按上述顺序生成 RC12 结果后，复核 RC13 时给 `verify-rc12.py` 的两次调用均传入 `--version 13` 与 RC13 安装包、SHA-256。网关输入使用 `dist/c3-rc13-v10-verify/candidate-ctx.json`，输出使用 `bench/c3-holdout-v10/rc13-remote-result.json`。程序逐场与 RC12 留存的检索结果和读者请求核对，将报告写入 `rc13-verification.json`。
