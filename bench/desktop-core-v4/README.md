# 第四轮中文桌面跨会话测试

RC21 在真实 DeepSeek Harness 主测试中答对 **1/6**，和 Mem0 OSS 3.3.1 持平，少于 RC20 的 2/6。这轮没有观察到 RC21 领先 Mem0。题量很小，六次配对比较的双侧精确 p 值均为 1，无法据此判断三个系统的整体水平或排名。

| 条件 | RC21 | RC20 | Mem0 |
| --- | ---: | ---: | ---: |
| [真实 DSH 原生流程，主指标](summary.json) | 1/6 | 2/6 | 1/6 |
| [统一证据预算的 DSH 会话](budget-summary.json) | 0/6 | 1/6 | 1/6 |
| [共享读者复核](shared-results.json) | 3/6 | 3/6 | 4/6 |

36 次 DSH 最终作答均为有效字母，全部保留，无中断、重答或剔除。[Mem0 抽取](extraction.json)的 12 个请求均返回 HTTP 200 并正常结束，SDK 未报告错误。共享读者的 18 组输入对应 12 个不同请求，另有 6 组复用相同请求的首次回答。

## 证据和答案为什么要分开看

逐条比较 [RC21](candidate.json) 和 [RC20](baseline.json) 的原生注入内容，两版在全部 6 题中分别给出了相同的文本。在统一预算的 [RC21](budget-candidate.json) 和 [RC20](budget-baseline.json) 会话中，两版的引文也逐题相同。两个条件下唯一拉开两版分数的都是第 1 题。引文已明说贺之负责展签，RC20 的会话选了贺之，RC21 的会话选了许原。单看这道题的答题差异，无法归因于检索变化。

[Mem0 原生](mem0-native.json)和[统一预算](budget-mem0.json)也出现类似波动。两组引文完全相同，第 2 题由错变对，第 5 题由对变错，总分没变。共享读者复核能让内容相同的请求直接共用一份答案，但采用了另一种提示格式，不能代替 DSH 原生实测。

以下问题可以从[原始陈述](cases.json)和实际引文直接核对。

- **条件被截短。** 第 3 题说阴天没下雨。两版插件都注入了阴天在钟楼旁集合的原话，另一条引文却只剩“图书馆门厅集合”，丢掉了“只有下雨时”这个前提。两次原生会话都选了“还没约地点”。
- **规则和对象没有连起来。** 第 4 题要先知道录音笔贴了蓝标，再用颜色规则确定放入矮柜。两版插件的原生引文只有颜色规则，缺少录音笔的标签。共享读者凭同样不完整的插件引文选对了，不能据此断定检索已找全证据。
- **交接后的负责人没有稳定保留。** 第 5 题中，两版插件原生流程给出了前后两条记录，最终读者仍选了旧保管人。按第二次写入时间回放时，[RC21](evidence-candidate.json) 和 [RC20](evidence-baseline.json) 都只取回旧分工，[Mem0](evidence-mem0.json) 取回了交接前后两条。这是共享读者复核里 Mem0 多答对的唯一一题。

## 如何比较

本轮用 6 个新编的虚构场景，每题在两个独立会话中各说一句话，第三次会话提出四选一问题。A、B、C、D 各有一至两次为正确选项。提交 `8e43cca` 在测试前封存了[输入](cases.json)、[金标](gold.json)、[主协议](protocol.json)和[补充协议](budget-protocol.json)。RC21 代码提交为 `21596dc`，提交 `466e5e7` [锁定了本轮唯一的候选归档](candidate-lock.json)。在归档锁定前，评测人员未向开发者汇报题目、引文或答题结果。

1. **主指标使用真实 DeepSeek Harness。** RC20 和 RC21 用各自安装包的中文本地配置，在独立工作区写入和提问。Mem0 OSS 3.3.1 每题使用独立用户标识，调用两次 `Memory.add` 并启用 `infer: true`。用原始问题检索前两条结果，经过适配器提供给 DSH。三个系统使用同一最终读者、指令、问题和选项。两版插件按原生逻辑选择并格式化引文。
2. **统一预算后，用 DSH 再做一次独立比较。** 沿用原始写入。两版插件按第二句录入后 1 毫秒的时点检索，Mem0 沿用首次检索结果。按原有顺序选前两条有效引文，每条最多 160 个 Unicode 码点。三个系统使用同一适配器和新会话。相同上限允许实际长度、条数和信息量不同。
3. **共享读者复核限长引文。** 绕过 DSH，使用[本地 C³-D 的请求格式](../c3-holdout-v10/score-default.py)直接向 Qwen 提问。固定种子 42、温度 0、单个大写选项字母的输出约束。完整请求的 SHA-256 相同就复用同一份首次回答。[复核脚本](shared-reader.mjs)把本轮协议和[第三轮脚本](../desktop-core-v3/shared-reader.mjs)放入同一个临时目录，运行后清理。

逐题保留第一次最终回答，去除首尾空白后必须与金标完全相同。格式错误、SDK 写入失败均按答错计，空检索仍计入分母。三个指标共享题目，分别用双侧精确 McNemar 检验比较配对结果，不把三项合并计分。引文文件里的 `writes` 对插件表示场景中两条陈述的次序，对 Mem0 表示每次写入返回的记忆条数。

## 复核和复跑

仓库根目录执行 `node bench/desktop-core-v4/shared-reader.mjs --verify` 可离线重建请求和哈希，检查相同请求是否共用首次回答并重新计分。对两个 DSH 指标，在 PowerShell 执行以下命令将重算结果写到新目录。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v4'
$driver = 'bench/desktop-core-v1'
$r = 'bench/desktop-core-v4'
$out = Join-Path $env:TEMP ('desktop-scores-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $out | Out-Null
node "$driver/compare.mjs" "$r/mem0-native.json" "$r/baseline.json" "$r/candidate.json" "$out/summary.json"
node "$driver/compare.mjs" "$r/budget-mem0.json" "$r/budget-baseline.json" "$r/budget-candidate.json" "$out/budget-summary.json"
Remove-Item Env:DESK_CORE_SUITE
```

如需实际调用模型，按照[第三轮复跑命令](../desktop-core-v3/README.md#复跑)准备 Node.js 24、DSH CLI 0.2.2-rc.5、中文 BGE 和 Qwen2.5-1.5B-Instruct Q5_K_M。将 `$baseline` 和 `$candidate` 分别指向本轮协议与候选锁指定的 RC20 和 RC21 归档，将命令块中的 `desktop-core-v3` 换成 `desktop-core-v4`。运行时使用新的空目录，避免覆盖首次记录。
