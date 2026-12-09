# Mem0 自动抽取的 24 场中文配对复核

本目录复测 `mem0ai/oss` 3.3.1 的 `infer:true`。它是从第三轮 C³-D 的 128 个新场景中事前抽取的子样本。候选 `dsh-mind-mem-plugin@0.13.0-rc.3` 的 tarball SHA-256 为 `c241417bae01622b4f1ed6f639b3a09aa7a78eaaa8b89734d26e1fc5e1985042`。抽取程序先将 `sha256('dsh-mem0-infer-audit/'+ID)` 升序排名前 24 的题目写入清单，接下来才让 SDK 读取会话。每场只占一题，所有入选场景均保留。[预注册协议](protocol.json) · [ID 清单](manifest.json) · [母样本协议](../c3-holdout-v3/README.md)

每场对应一个独立的 Mem0 用户。SDK 一次接收带原说话人标注、按时序排列的 `role:user` 消息数组。使用其自带的抽取提示、JSON 输出约束、内存向量库和搜索器。向量来自本地 BGE-small-zh-v1.5（512 维）。写入器和读者使用同一个 Qwen2.5-1.5B-Instruct Q5_K_M 模型文件，SHA-256 为 `b46661073c18e5b56a41fa320975f866a00def1ff08feef4718e013258896f8c`。抽取器使用单槽 CPU、温度 0、seed 42、640 个生成 token 上限，复用完全相同的输入前缀。题干检索最多两条记忆，每条按 160 个 Unicode 码点截断。读者请求、共享缓存键、温度、输出字母约束和金标与主评一致。复跑时会生成逐场抽取日志 `rows.jsonl`。[配对判分](paired-rows.json)

预注册上下文为 8192 个 token。SDK 的英文系统提示较长。我们在查看答题分数前固定了补充规则，对结束原因异常或服务报错的场景用 16384 个 token 重试，保持相同生成预算。原协议分数与补充分数分别保存。模型若返回空记忆或无效 JSON，问答器得到空上下文。评测程序不会补原文，也不会修正 SDK 的抽取内容。[补充规则](repair-rule.txt) · [原协议汇总](summary.json) · [16K 复核汇总](repair16k/summary.json)

| 同一批 24 场 | 正确题数 | 准确率 |
| --- | ---: | ---: |
| 直接提供最近两句 | 21 | 87.5% |
| Mem0 自动抽取，4 场在 16K 复核 | 20 | 83.3% |
| RC3 | 18 | 75.0% |
| Mem0 原文写入 | 18 | 75.0% |
| Mem0 自动抽取，全部使用预注册 8K | 18 | 75.0% |
| RC2 | 13 | 54.2% |
| 闭卷 | 8 | 33.3% |

8K 时有 4 场到达上下文上限，SDK 收到不完整 JSON。16K 复核使其中 3 场恢复有效记忆，余下 1 场触及 640 个输出 token 上限。复核后 Mem0 共写入 37 条记忆、23 场有问答上下文。RC3 与复核后的 Mem0 在 17 场均答对，1 场只有 RC3 答对，3 场只有 Mem0 答对，3 场均答错。双侧精确配对检验 p=0.625。[逐题配对](repair16k/paired-rows.json)

在项目根目录执行，使用主评的 BGE `19872` 与 CPU 读者 `19942`，另在 `19943` 提供 8192 上下文的抽取器、`19944` 提供同参数的 16384 上下文抽取器。复跑时使用空的结果目录或从现有日志断点续跑。先按母样本说明生成相同的 `blind.json`、完整主评预测和读者缓存。

```powershell
$archive = 'dist/dsh-mind-mem-plugin-0.13.0-rc.3.tgz'
$hash = 'c241417bae01622b4f1ed6f639b3a09aa7a78eaaa8b89734d26e1fc5e1985042'
node bench/c3-mem0-infer-v3/run.mjs ids $archive $hash
node bench/c3-mem0-infer-v3/run.mjs run $archive $hash
node bench/c3-mem0-infer-v3/run.mjs read $archive $hash
python bench/c3-mem0-infer-v3/score.py
$env:C3_MEM0_REPAIR_16K='1'
node bench/c3-mem0-infer-v3/run.mjs run $archive $hash
node bench/c3-mem0-infer-v3/run.mjs read $archive $hash
python bench/c3-mem0-infer-v3/score.py --repair16k
```
