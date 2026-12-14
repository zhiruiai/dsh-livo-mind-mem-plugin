# 中文桌面对话记忆第二轮

| 本地 Qwen 首次回答 | RC15 | RC14 | Mem0 OSS 3.3.1 |
| --- | ---: | ---: | ---: |
| DSH 原生流程 | 4/12 | 5/12 | 3/12 |
| 同一适配器，最多两条引文、各 160 个码点 | 2/12 | 5/12 | 4/12 |

原生流程中，RC15 和 Mem0 分别独对 3 题和 2 题，双侧精确 McNemar 检验 p = 1。RC15 与 RC14 的原生注入有 10 题逐字相同。其余两题中，RC15 的录音笔归还问题只给了值班员负责收回的规则，缺了谁值班的那句，RC14 答对而 RC15 答错。配音问题中 RC15 给出了配音人，遗漏了代号对应的作品，两版都答错。[原生统计](summary.json) · [RC15 原答与引文](candidate.json) · [RC14 原答与引文](baseline.json) · [Mem0 原答与引文](mem0-native.json)

两个版本都有相同的难点。露天海报的回答只收到默认用纸，漏掉了适用的例外。展品分工和惯用手两题，两个版本都给出了直接支持正确选项的证据，最终读者仍然选错。仅凭这次各一次的实际回答，无法区分模型辅助选句的波动和算法变化各自造成的影响。

等预算对照中，RC15 和 Mem0 分别独对 0 题和 2 题，双侧精确 p = 0.50。两版插件的引文逐题完全相同，每题各返回一条，但 4 题的最终选项不同。Mem0 在两种流程中传入的证据也完全相同，1 题的答案不同。真实 DSH 会话中其他上下文和模型输出可能波动，计分差异无法归因于两版插件的等预算检索。小样本结果不足以支持稳定胜负的结论。[等预算统计](budget-summary.json) · [RC15 检索证据](evidence-candidate.json) · [RC14 检索证据](evidence-baseline.json) · [Mem0 检索证据](evidence-mem0.json)

两项对照共计 72 个首次最终回答，均为有效选项。Mem0 的 24 次抽取请求全部返回 HTTP 200，停止原因为 `stop`，没有 SDK 错误或写入失败。插件的两份引文报告在 `writes` 中只记录陈述的先后序号，原始消息标识仅用于在本机查库。Mem0 的同名字段表示每次 SDK 写入返回的记忆条数。[Mem0 抽取记录](extraction.json) · [候选包与协议校验值](candidate-lock.json)

## 评测方法

12 道自编题各含两次陈述和一次跨会话提问，选项 A、B、C、D 各有三题正确。每题仅按首个最终回答计分。评测前封存输入、金标和两项协议，收到唯一候选包后单独记录其 SHA-256。开发方在候选包冻结后才能查看本轮题目与分数。[输入](cases.json) · [答案](gold.json) · [主协议](protocol.json) · [等预算协议](budget-protocol.json)

主指标使用真实 DSH。在独立 profile 中安装两版插件，每个场景使用单独的工作区，分三次启动 headless 进程。Mem0 OSS 3.3.1 对同一场景的两条陈述分别调用原生 `Memory.add` 并启用 `infer:true`，再按场景用户执行 `Memory.search`。宿主适配器向同一 DSH 读者传入排名靠前的两条结果。插件使用各自随包提供的中文配置。三个系统的实际注入长度可能不同。

次指标重用相同的输入与原始写入。插件从对应 DSH 数据库按第二次陈述时间加 1 毫秒的截止点回放 `selectMemory` 和 `responseContext`，检索过程只调用本地嵌入服务。Mem0 沿用首次检索结果。按返回顺序各取最多两条、每条前 160 个 Unicode 码点，分别通过同一适配器交给 DSH 重新作答。两项指标共用 12 道题。

## 复跑

本轮冻结的是 RC14 和 RC15。若从完整 Git 历史复建两个安装包，可按[评测包复现说明](../desktop-core-validation/RC16.md)分别运行 `repack.py 14` 和 `repack.py 15`。RC16 的改动参考过本轮错误，不参与本轮盲测。

使用 Node.js 24、DSH CLI 0.2.2-rc.5 和 `bench` 下的锁定依赖。按[模型服务设置](../c3-holdout-v7/README.md)在 19872 启动 BGE、在 19942 和 19945 启动相同权重的 Qwen2.5-1.5B-Instruct Q5_K_M。后两个端点分别用于最终读者及 Mem0 原生抽取。将 `DSH_CLI_JS` 指向 CLI 的 `lib/bin.js`，将 `$baseline` 与 `$candidate` 分别指向与协议和锁文件匹配的归档。从仓库根目录执行，输出使用新的临时目录。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v2'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('desktop-v2-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $run | Out-Null
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction.json'
$baseSha = (Get-FileHash $baseline).Hash.ToLowerInvariant()
$candidateSha = (Get-FileHash $candidate).Hash.ToLowerInvariant()
node "$driver/extract.mjs" "$run/extraction.json"
node "$driver/host.mjs" mem0 $baseline $baseSha "$run/mem0-native.json"
node "$driver/host.mjs" baseline $baseline $baseSha "$run/baseline.json"
node "$driver/host.mjs" candidate $candidate $candidateSha "$run/candidate.json"
node "$driver/compare.mjs" "$run/mem0-native.json" "$run/baseline.json" "$run/candidate.json" "$run/summary.json"
node "$driver/evidence.mjs" mem0 "$run/extraction.json" "$run/evidence-mem0.json"
node "$driver/evidence.mjs" baseline "$run/baseline.json.started" "$run/evidence-baseline.json"
node "$driver/evidence.mjs" candidate "$run/candidate.json.started" "$run/evidence-candidate.json"
node "$driver/host.mjs" mem0 $baseline $baseSha "$run/budget-mem0.json" "$run/evidence-mem0.json"
node "$driver/host.mjs" baseline $baseline $baseSha "$run/budget-baseline.json" "$run/evidence-baseline.json"
node "$driver/host.mjs" candidate $candidate $candidateSha "$run/budget-candidate.json" "$run/evidence-candidate.json"
node "$driver/compare.mjs" "$run/budget-mem0.json" "$run/budget-baseline.json" "$run/budget-candidate.json" "$run/budget-summary.json"
Remove-Item Env:DESK_CORE_SUITE
Remove-Item Env:DESK_CORE_EXTRACTION
```

如需只校验计分，可将 `$run` 指向本目录，改用新的输出文件名，仅执行两条 `compare.mjs` 命令。脚本核对输入、金标、协议和候选包摘要，并按每条回答重新核对正误。启动标记和 DSH 逐步日志仅留在本机。
