# 第四轮 C³-D 中文原生抽取对照

从 160 道第四轮新题中预先抽样 24 场，每个场景取一道题。与前 288 场的去重由母样本协议完成。抽样种子为 `dsh-c3-v4-mem0-infer-audit-24/`。先冻结插件和抽样规则，再写入 24 个场景 ID，随后才运行 Mem0 的抽取。RC4 包的 SHA-256 为 `368e128a9a861e62c7af4b146e9d449ba516c4a66fa5983c1cf3fc0aa45f260f`，24 场清单的 SHA-256 为 `92529b523124bb0194baffeea153a70f7066ffbd68193cccb746be22e72f90be`。[抽样与计算协议](protocol.json) · [清单](manifest.json) · [母样本协议](../c3-holdout-v4/protocol.json)

Mem0 开源 SDK 3.3.1 的默认 `infer:true` 写入同一场景原始发言的有序数组，每条消息保留说话人标注。每场使用独立用户。SDK 的原生提示交给本地 Qwen2.5-1.5B-Instruct Q5_K_M 单槽 CPU、温度 0、seed 42、16384 个上下文 token 和最多 2048 个输出 token。模型文件与主评读者完全相同。BGE-small-zh-v1.5 提供 512 维向量，程序对每个响应核验维度、数量、索引、非零和有限值。SDK 原样决定实际写入的记忆，程序保留停止原因、无效 JSON 与空输出。

读者使用同一个 CPU 服务、同一请求模板、静态语法约束、相同题目选项和标签。检索使用题干，每条最多 160 个 Unicode 码点，共两条，原文模式 Mem0 使用 `infer:false`。对照含 RC4、上一版本、最近两句和闭卷。准确率按全部入选场景计算，配对检验为双侧精确 McNemar。[汇总](summary.json) · [逐题配对](paired-rows.json)。复跑时会生成逐场抽取日志 `rows.jsonl`。

| 同一批 24 场 | 正确题数 | 准确率 | 仅 RC4 正确 | 仅对照正确 | 双侧 p |
| --- | ---: | ---: | ---: | ---: | ---: |
| RC4 | 21 | 87.5% | — | — | — |
| Mem0 原文写入 | 21 | 87.5% | 1 | 1 | 1.000 |
| Mem0 自动抽取 | 17 | 70.8% | 6 | 2 | 0.289 |
| RC3 | 20 | 83.3% | 2 | 1 | 1.000 |
| 直接提供最近两句 | 18 | 75.0% | 3 | 0 | 0.250 |
| 闭卷 | 14 | 58.3% | 8 | 1 | 0.039 |

Mem0 在 24 场中共保存 45 条记忆，24 场均召回上下文。24 次模型抽取均正常结束，23 次直接符合 SDK 的严格结构，另 1 次由 SDK 内置的宽松路径解析成功。83 次向量请求均通过校验，未发生截断或服务失败。两种系统在 15 场都答对，在 1 场都答错，另有 6 场只有 RC4 答对、2 场只有自动抽取的 Mem0 答对。这批题的 4 题净领先对应 16.7 个百分点，样本不足以确立总体优势。判断适用于此模型、数据子集和证据预算。[抽取与应答汇总](summary.json)

复跑时依照母样本说明准备相同的输入，在端口 `19872` 运行 BGE、`19942` 运行主读者、`19945` 运行 16K 的 CPU 抽取器。提取器可复用逐字相同的系统提示前缀。使用新的结果目录完整运行，或保留日志断点续跑。

```powershell
$archive = 'dist/dsh-mind-mem-plugin-0.13.0-rc.4.tgz'
$hash = '368e128a9a861e62c7af4b146e9d449ba516c4a66fa5983c1cf3fc0aa45f260f'
node bench/c3-mem0-infer-v4/run.mjs ids $archive $hash
node bench/c3-mem0-infer-v4/run.mjs run $archive $hash
node bench/c3-mem0-infer-v4/run.mjs read $archive $hash
python bench/c3-mem0-infer-v4/score.py
```
