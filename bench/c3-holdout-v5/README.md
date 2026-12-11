# 第五轮独立中文短对话评测

从 C³-D 官方 test 预抽 96 个场景，每场用一道原题。抽样前排除前四轮 448 个场景及去除空白后完全相同的对话。封存输入的 SHA-256 为 `3d3e9c494a436dadd279cb9864c53ea48899c119fce19a3f21e1805f63754fa8`。另按预先确定的哈希顺序抽 24 场做 Mem0 原生自动提取对照。[抽样协议](protocol.json) · [抽取子集清单](../c3-mem0-infer-v5/manifest.json)

同一场景的所有系统共享问题、读者、选项和引文预算。检索只看题干，每场最多交给读者两条原话或抽取后的记忆，每条最多 160 个 Unicode 字符。Mem0 OSS 采用 JS SDK 3.3.1。主评的 Mem0 逐条存入原文，24 场子集另跑 SDK 默认抽取。候选包与上一个候选版通过同一套固定参数和代码路径。短对话直接选项匹配衡量有检索辅助的问答效果。[原始数据](https://github.com/nlpdata/c3) · [模型校验值与启动参数](../c3-holdout-v3/README.md)

## 96 场中文短对话

| 系统 | 答对题数 | 提供引文的题数 |
|---|---:|---:|
| DSH 0.13.0-rc.5 | 68/96 | 87 |
| DSH 0.13.0-rc.4 | 68/96 | 87 |
| Mem0 OSS 3.3.1 原文写入 | 65/96 | 96 |
| 原对话最后两条发言 | 69/96 | 96 |
| 闭卷 | 24/96 | 0 |

RC5 在 6 题上独自答对，Mem0 原文模式在 3 题上独自答对。差值为 +3.13 个百分点，按场景重采样的 95% 区间为 −3.13 至 +9.38 个百分点，配对双侧检验 p=0.508。在本批题中，RC5 和 RC4 给读者的文本逐题相同。9 场存有原话但未给出引文。96 场中 60 场只有一至两条发言，最近两句在这些场景能够覆盖整段对话。[指标和成对区间](metrics.json) · [逐题选项](questions.csv) · [来源审计](audit.csv)

RC5 安装包的 SHA-256 为 `9ec5e62eb6a37d908568f38b79708d7dd6a2628dff518aaec311fd96008a4b59`。每个读者请求根据完整问题、引文、提示和生成参数计算哈希。五组共产生 269 个不同的请求，均以 stop 结束。插件两组和 Mem0 原文组分别校验了 109、109 和 393 次向量请求，均未出现传输或向量格式错误。

## 24 场 Mem0 自动提取对照

同一批 24 场中，RC5、RC4 和 Mem0 原文模式各答对 16 题，Mem0 默认自动提取答对 14 题，最近两句答对 17 题，闭卷答对 5 题。与自动提取相比，RC5 独自答对 4 题，自动提取独自答对 2 题，双侧精确检验 p=0.688。该子集的样本量不足以确定两者的总体排序。[逐题配对](../c3-mem0-infer-v5/paired-rows.json)

Mem0 自动提取保存 69 条记忆，24 场均召回了材料。24 次模型调用均正常结束，81 次向量请求均完成校验。SDK 用严格格式解析 23 次、内置宽松格式解析 1 次，记录的 SDK 与服务错误数均为零。[抽取与读者审计](../c3-mem0-infer-v5/summary.json)

## 复现

安装 bench 的依赖后，在仓库根目录按第三轮说明启动 BGE 和 Qwen 单槽 CPU 读者。默认抽取另启动一份相同权重的 Qwen，将读者参数中的端口改为 19945，上下文改为 16384，开启 prompt cache。以下命令中的 `$candidateArchive` 和 `$candidateSha` 分别指向要复核的安装包及其 SHA-256。脚本会重新检查输入、模型返回的向量以及目标安装包。

```powershell
$env:C3_BENCH_ROUND = '5'
$rc4 = 'dist/dsh-mind-mem-plugin-0.13.0-rc.4.tgz'
$rc4Sha = '368e128a9a861e62c7af4b146e9d449ba516c4a66fa5983c1cf3fc0aa45f260f'
python bench/c3-holdout-v5/prepare.py
node bench/c3-holdout-v4/recent.mjs
node bench/c3-holdout-v4/retrieve.mjs release $rc4 $rc4Sha
node bench/c3-holdout-v4/retrieve.mjs mem0
node bench/c3-holdout-v4/retrieve.mjs candidate $candidateArchive $candidateSha
node bench/c3-holdout-v4/reader.mjs closed release mem0 recent candidate
python bench/c3-holdout-v4/score.py
node bench/c3-mem0-infer-v4/run.mjs ids $rc4 $rc4Sha
node bench/c3-mem0-infer-v4/run.mjs run $rc4 $rc4Sha
node bench/c3-mem0-infer-v4/run.mjs read $rc4 $rc4Sha
python bench/c3-mem0-infer-v4/score.py
```
