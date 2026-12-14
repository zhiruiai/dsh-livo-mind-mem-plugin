# 中文桌面跨会话记忆对照

| 本地 Qwen 首次回答 | RC14 | RC13 | Mem0 OSS 3.3.1 |
| --- | ---: | ---: | ---: |
| 真实 DSH 原生流程 | 4/8 | 2/8 | 2/8 |
| 统一适配器，每题最多 2 条 × 160 字符 | 2/8 | 2/8 | 2/8 |

原生流程中，RC14 相对 RC13 在更正当前地点和区分两个展览的交付格式上各多答对一题；相对 Mem0 在当前地点和改期前的旧时间上各多答对一题。两组配对的双侧精确 McNemar 检验均为 p = 0.50。RC14 的其余四题里，三题已经给到能核对归属、个人偏好或现有信息的引文，读者仍选错；条件交接的一题漏掉了说明例外的第二句。[逐题 RC14](candidate.json) · [逐题 RC13](baseline.json) · [逐题 Mem0](mem0-native.json) · [配对统计](summary.json)

统一预算后，RC13 与 RC14 返回的引文逐题相同。RC14 与 Mem0 各独对 1 题，两边同时答对 1 题、同时答错 5 题，双侧精确 p = 1。八道自拟短对话不足以推断在其他用户或模型上的排名。[等预算配对统计](budget-summary.json) · [RC14 检索证据](evidence-candidate.json) · [Mem0 检索证据](evidence-mem0.json)

两项指标共计 48 个首次最终回答，均为有效选项。两次插件安装各录入 16 条独立 DSH 用户消息；Mem0 原生 SDK 提交 16 次自动抽取，模型响应 16 次，SDK 错误和写入失败均为零。Mem0 的首次空 profile 初始化曾在创建适配器目录时中止，修复后才开始发题，保留的 48 个答案均只生成一次。[Mem0 写入记录](extraction.json)

这八道题是自行编写的小型功能对照。每题有两个按顺序提交的陈述、一个新会话问题和四个备选答案。两版插件分别在独立 DSH profile 中安装，每题使用独立工作区。Mem0 的每题使用独立 userId，两条陈述分别调用原生 SDK 的 `Memory.add`，启用 `infer:true`，再用原问题调用 `Memory.search`。选项只进入最终提问的 DSH 系统提示。

输入和答案哈希在开发方提供唯一候选安装包之前封存。每臂每题只取首次 DSH 最终回答，去除首尾空白后与标准选项比较。自动抽取没有产出记忆时，保留空上下文再作答。SDK 写入抛错计该题错误。报告中的证据是 DSH 对话日志内实际写入的记忆消息，包含格式说明。Mem0 每题最多两条、每条最多 160 个 Unicode 码点；插件使用实际宿主注入策略，各题的实际字符数见结果。这项测试衡量整套宿主配置，证据预算没有完全配平。[封存协议](protocol.json)

## 复跑

使用 Node.js 24、DSH CLI 0.2.2-rc.5 和 `bench/node_modules` 下的 Mem0 OSS 3.3.1。本地读者服务为 `127.0.0.1:19942/v1`，Mem0 抽取服务为 `127.0.0.1:19945/v1`，两者均加载 Qwen2.5-1.5B-Instruct Q5_K_M。中文向量端点为 `127.0.0.1:19872/v1`，使用 512 维 bge-small-zh-v1.5。先从仓库根目录配置环境。

```powershell
$env:DSH_CLI_JS = 'C:\path\to\@deepseek-ai\dsh\lib\bin.js'
$suite = 'bench/desktop-core-v1'
$rc13 = 'dist/rc13-final/dsh-mind-mem-plugin-0.13.0-rc.13.tgz'
$rc14 = 'dist/desktop-core-candidate/dsh-mind-mem-plugin-0.13.0-rc.14.tgz'
$run = Join-Path $env:TEMP ('desktop-core-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $run | Out-Null
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction.json'
$sha13 = (Get-FileHash $rc13).Hash.ToLowerInvariant()
$sha14 = (Get-FileHash $rc14).Hash.ToLowerInvariant()
node "$suite/extract.mjs" "$run/extraction.json"
node "$suite/host.mjs" mem0 $rc13 $sha13 "$run/mem0.json"
node "$suite/host.mjs" baseline $rc13 $sha13 "$run/baseline.json"
node "$suite/host.mjs" candidate $rc14 $sha14 "$run/candidate.json"
node "$suite/compare.mjs" "$run/mem0.json" "$run/baseline.json" "$run/candidate.json" "$run/summary.json"
```

每次实验使用新的输出目录。脚本写入同名的 .started 文件，拦住意外重复调用。首次生成失败时保留该次的原始日志。两个插件档案的 SHA-256 均在输出中保存。Mem0 臂校验 RC13 参考档案后仅加载原生 SDK 检索的证据。

## 等证据预算的第二项指标

公开的两版插件引文报告中，`writes` 用 1、2 标出各场陈述的顺序。原始 DSH 消息标识仅用于在本机查库，本轮历史报告也已用同一规则去标识化。Mem0 的 `writes` 记录各次调用返回的记忆条数。

在读取三臂的答案、证据和分数前，另行固定次指标的规则。插件直接重用首次实验各自的 DSH 写入库，使用对应安装包的检索器和实际用户身份，以第 2 次输入后 1 毫秒为截止点选证据。Mem0 重用原生 SDK 的首次检索结果。三个系统都保留返回顺序，最多两条，每条 160 个 Unicode 码点。三臂都在空 DSH profile 里通过同一个适配器把证据交给读者。逐题记录实际证据和首次答复。两项指标共用这八道题。[等预算协议](budget-protocol.json)

等预算回放调用安装包的 selectMemory 和 responseContext，搜索时只提供原问题与 BGE 向量端点。原生宿主还可以在检索后补入其他原话。例如在更正和简称两题，RC14 原生宿主实际给了两段引文，次指标的检索器各返回一段。两项指标分别衡量用户最终看到的回答，以及统一格式和预算时检索证据对作答的帮助。

~~~powershell
node "$suite/evidence.mjs" mem0 "$run/extraction.json" "$run/evidence-mem0.json"
node "$suite/evidence.mjs" baseline "$run/baseline.json.started" "$run/evidence-baseline.json"
node "$suite/evidence.mjs" candidate "$run/candidate.json.started" "$run/evidence-candidate.json"
node "$suite/host.mjs" mem0 $rc13 $sha13 "$run/budget-mem0.json" "$run/evidence-mem0.json"
node "$suite/host.mjs" baseline $rc13 $sha13 "$run/budget-baseline.json" "$run/evidence-baseline.json"
node "$suite/host.mjs" candidate $rc14 $sha14 "$run/budget-candidate.json" "$run/evidence-candidate.json"
node "$suite/compare.mjs" "$run/budget-mem0.json" "$run/budget-baseline.json" "$run/budget-candidate.json" "$run/budget-summary.json"
~~~
