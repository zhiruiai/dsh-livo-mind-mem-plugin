# 第五轮中文桌面跨会话测试

**在真实 DeepSeek Harness 的首答中，RC22 答对 3/8，Mem0 OSS 3.3.1 答对 4/8。** 统一证据上限后，RC22 和 RC21 的得分都高于 Mem0。这 8 道题没有显示出哪个系统能稳定领先，也未显示 RC22 相比 RC21 提高了新题得分。

| 计分方式 | RC22 | RC21 | Mem0 | RC22 对 Mem0 双侧精确 p 值 |
| --- | ---: | ---: | ---: | ---: |
| [原生 DSH 首答，主指标](summary.json) | 3/8 | 3/8 | 4/8 | 1 |
| [统一证据预算后交给 DSH](budget-summary.json) | 5/8 | 5/8 | 4/8 | 1 |
| [共享读者复核](shared-results.json) | 5/8 | 5/8 | 3/8 | 0.6875 |

两个 DSH 条件下共 48 次首答，全部输出有效字母。没有重答或剔除。[Mem0 自动抽取](extraction.json)共调用 16 次，均返回 HTTP 200，结束原因都是 `stop`，SDK 未报告错误。共享读者的 24 组输入中有 16 个不同请求。

## 错在了哪里

| 题目 | 参考答案 | [RC22 原生首答](candidate.json) | [Mem0 原生首答](mem0-native.json) |
| --- | --- | --- | --- |
| 周一例会的提醒 | 十五分钟 | 十分钟 | 十五分钟 |
| 回程始发站 | 南站 | 北站 | 东站 |
| 客户要改标题 | 可编辑的源文件 | 可编辑的源文件 | PDF 文件 |
| 找谁核实摊位费 | 阿岚 | 阿岚 | 阿岚 |
| 谁负责剪辑 | 阿禾 | 阿禾 | 我 |
| 正好 5 GB 时的归档时间 | 本月底 | 这周末 | 本月底 |
| 猫砂的新分类 | 养猫 | 食品 | 养猫 |
| 妹妹的公交卡余额 | 十七元 | 二十三元 | 二十三元 |

- 第 1 题原生引文只留下变更后的“会前一刻钟”，丢失了“周一例会”的限定。第 6 题只有“超过 5 GB”的例外，漏掉了正常归档时间。Mem0 在这两题检索到了相关安排。
- 第 2、7、8 题中，RC22 原生流程找回了两条相关陈述，最终仍答错。拿到两张卡的图案和余额后，模型用了另一张卡的金额。
- 第 3 题的原生引文保留了“客户想自己改文字”这个例外。Mem0 检索到的两条记录都只提到 PDF。第 5 题 RC22 同时拿到了原分工和旁人提建议的记录，依然选中了负责剪辑的人。

[RC21 原生引文](baseline.json)与 RC22 只有第 5 题不同，两版都答对了该题。[RC22 限长引文](evidence-candidate.json)与 [RC21 限长引文](evidence-baseline.json)逐题一致。统一证据预算和原生流程还存在检索时间与提示格式的差异。第 6 题限长引文仍漏掉了月底归档的常规安排，模型选对也不能证明证据齐全。第 2、8 题在共享读者条件下同样存在证据不完整却选对的情况。

[Mem0 限长引文](evidence-mem0.json) · [统一适配器下的 RC22](budget-candidate.json) · [RC21](budget-baseline.json) · [Mem0](budget-mem0.json)

## 条件与限制

本轮使用 8 道新编中文四选一题。RC22 代码和安装包在出题前已经固定。独立出题者只参考第四轮题目和答案文件的格式，没有查看插件实现。多人分工、有条件的例外、跨会话关联、安排变更各两题。提交 `7c6f75e` 在首次运行前同时固定了[输入](cases.json)、[参考答案](gold.json)、[主协议](protocol.json)、[补充协议](budget-protocol.json)和[候选安装包哈希](candidate-lock.json)。

每题先后录入两条陈述，在新的会话里提问。正确选项 A 至 D 各两次。计分采用首次最终输出，去除首尾空白后必须与参考字母完全一致。原生抽取失败和错误格式都算错，空检索保留在分母中。同一套问题用三种方法读出答案，不能合并为 24 道独立题。这些合成题只代表本机测试的几类中文对话，无法给出产品排名。

1. 原生流程中，插件分别使用各自的中文本地配置，在独立的 DSH profile 中运行。每个场景有自己的工作区。Mem0 OSS 3.3.1 以独立用户标识调用两次 `Memory.add`，开启 `infer:true`。自动抽取采用同一权重的本地 Qwen 和 16K 上下文窗口，检索时只提供问题，取前两条结果，每条上限 160 个 Unicode 码点。适配器把结果交给同一 DSH CLI。三个系统均使用 DSH 0.2.2-rc.5、同一套作答指令、选项和本地 Qwen2.5-1.5B-Instruct Q5_K_M。原生流程允许插件自行组织引文和提示。
2. 统一证据预算时，两个插件在第二条陈述后 1 毫秒的时点重建记忆选择，Mem0 使用同一次原生检索。三方使用同一适配器，均限制为两条原文，每条上限 160 个码点。该条件单独调用 DSH。
3. 共享读者复核使用上一项的证据和统一的选择题提示，温度为 0，种子为 42，仅允许输出 A 到 D。序列化后完全相同的请求只调用本地模型一次，所有相同请求共用第一次回答。这项检查用于排除相同请求的生成波动，其提示格式与 DSH 不同。

## 复跑与核验

参照[模型配置](../c3-holdout-v7/README.md)启动 BGE、Qwen 读者和 16K 抽取器。用 [repack.py](../desktop-core-validation/repack.py) 从完整 Git 历史复建 RC21 和 RC22，分别设为 `$baseline` 和 `$candidate`。采用[第三轮复跑命令](../desktop-core-v3/README.md#复跑)，把命令块内的 `desktop-core-v3` 替换为 `desktop-core-v5`。请使用全新输出目录。

以下操作只读取公开结果，无需模型。离线重算配对分数时，命令检查安装包、题目和协议的哈希，核验回答格式并逐题重新计分。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v5'
$r = 'bench/desktop-core-v5'
$out = Join-Path $env:TEMP ('desktop-scores-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $out | Out-Null
node bench/desktop-core-v1/compare.mjs "$r/mem0-native.json" "$r/baseline.json" "$r/candidate.json" "$out/summary.json"
node bench/desktop-core-v1/compare.mjs "$r/budget-mem0.json" "$r/budget-baseline.json" "$r/budget-candidate.json" "$out/budget-summary.json"
node "$r/shared-reader.mjs" --verify
Remove-Item Env:DESK_CORE_SUITE
```
