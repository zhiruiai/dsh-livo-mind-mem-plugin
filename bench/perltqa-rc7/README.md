# 中文人物与社会关系检索

采用 PerLTQA 发布的中文个人资料与社会关系问题，对作者标注的 Reference Memory 编号评分。沿用前三组固定的角色哈希顺序，排除已经使用的 24 名，测试剩余 8 名。两套系统从空库写入 194 条个人资料和人物关系，回答全部 344 个问题。每人使用独立的记忆范围。两边使用同一款本地中文 BGE，Mem0 使用原生 JavaScript OSS 3.3.1 的原文写入和检索接口。此项打分只涉及证据排名。[原始数据和许可](https://github.com/Elvin-Yiming-Du/PerLTQA/tree/8d9e19868e239740ef701e603ec205cd581f221b) · [固定协议](protocol.json)

| 命中作者标注的来源 | RC7 | Mem0 | RC7 相对差及 95% 区间 |
| --- | ---: | ---: | --- |
| 第一条 | 286/344 | 298/344 | −3.49 个百分点［−17.15，+6.75］ |
| 前两条 | 292/344 | 321/344 | −8.43 个百分点［−22.86，+2.11］ |

区间按人物配对重采样 10,000 次。失误集中在一个账户。该账户有 23 条来源全部成功写入，但有些提问询问朋友的职业、外貌或国籍，RC7 却给出了账户本人的字段。这 8 人对 RC7 是新样本，对后续基于该问题做的修复属于回归样本。[逐题结果及传输记录](results.json)

同一批问题用 RC8 和 RC9 从空库重新检索，均有 309/344 把正确来源排在第一，315/344 把正确来源列入前两条。Mem0 分别为 298/344、321/344。RC9 在首条多命中 11 题，前两条少命中 6 题。按人配对的 95% 区间分别为 [−0.57，+6.85] 和 [−5.57，+2.12] 个百分点。RC8 首次重建因本地向量请求异常而中止；完整重跑 RC8 和 RC9 均为零传输错误。[RC8 逐题结果](rc8-results.json) · [RC9 逐题结果](rc9-results.json)

在仓库根目录运行以下命令，先启动第七轮的本地 BGE 服务并设好 `$candidateArchive`。[服务说明](../c3-holdout-v7/README.md)

```powershell
python bench/perltqa-rc7/prepare.py
$env:BLIND_EVAL_DIR = (Resolve-Path bench/perltqa-rc7).Path
$env:BLIND_OUTPUT_DIR = $env:BLIND_EVAL_DIR
node bench/cmrc-holdout-v3/run.mjs mem0
node bench/cmrc-holdout-v3/run.mjs candidate $candidateArchive
python bench/perltqa-rc7/score.py
```

## 另测中文人称与删除的功能回归

此用例由项目编写，曾用于修复 RC9。两个独立工作区各写入一条虚构资料，交换作者和同事的姓名。每组包含写入、询问作者、询问同事、询问未提及的人、删除，以及删除后再次询问两人，共 14 步。在真实 DSH 0.2.2-rc.1 上，RC9 通过 14/14，Mem0 OSS 3.3.1 原文模式通过 9/14，自动抽取模式通过 8/14。只计算十个自然语言问答时，分别为 10/10、5/10 和 4/10。三组使用相同的中文 persona、原始问题和判分函数。Mem0 使用原生 SDK 存取、同一用户范围的检索和逐条删除，DSH 适配器把检索材料交给同一个本地 Qwen。候选插件使用原生记忆注入。[固定用例及判分](../perltqa-rc8/host-controls.mjs) · [RC9 原始回答](../perltqa-rc8/host-controls-rc9-dsh1.json) · [Mem0 原文](../perltqa-rc8/host-mem0-raw-dsh1.json) · [Mem0 自动抽取](../perltqa-rc8/host-mem0-infer-dsh1.json)

两个 Mem0 模式都在每个工作区写入一条、删除一条，随后枚举和检索都为空。删除后在空证据上，原文组的读者有一次答出了未提供的职业；自动抽取组有一次正确表达了不确定，但“未知。”未被原判分规则接受。固定 persona 强调“当前提问的人的职业”，可能影响第三方职业问题。这两个世界只用于复核具体行为。[Mem0 适配器](../perltqa-rc8/mem0-control.mjs)

启动本地 19872、19942、19945 服务后，可分别运行以下命令。两个结果路径应指向新文件。

```powershell
node bench/perltqa-rc8/host-controls.mjs $candidateArchive $candidateSha $rawResult raw
node bench/perltqa-rc8/host-controls.mjs $candidateArchive $candidateSha $inferResult infer
```
