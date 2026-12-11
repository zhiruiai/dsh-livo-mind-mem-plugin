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
