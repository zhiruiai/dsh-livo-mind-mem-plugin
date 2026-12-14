# 第三轮中文桌面对话测试

RC17 在这 8 个自编场景的真实 DSH 会话中首次答对 **3 题**，与 RC16 持平，比 Mem0 OSS 3.3.1 多答对 2 题。三项比较中，RC17 与 Mem0 的差异均未达到统计显著。样本很小，三个条件重复使用同一批题，不能把结果合并或推断为通用排名。

| 条件 | RC17 | RC16 | Mem0 | RC17 对 Mem0 的 p 值 | RC17 对 RC16 的 p 值 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [原生 DSH 流程，主指标](summary.json) | 3/8 | 3/8 | 1/8 | 0.5 | 1 |
| [DSH 统一证据预算](budget-summary.json) | 2/8 | 3/8 | 0/8 | 0.5 | 1 |
| [共享读者复核](shared-results.json) | 4/8 | 4/8 | 3/8 | 1 | 1 |

表中 p 值来自配对的双侧精确 McNemar 检验。48 次 DSH 终答均为有效字母，全部计分，无中断或重答。[Mem0 的 16 次抽取](extraction.json) 均返回 HTTP 200 并正常结束，SDK 没有报告错误。共享读者对 24 组输入发出 16 个不同请求，其余 8 组复用相同请求的首次回答。此项使用受约束的本地模型，未经过 DSH。

## 逐题看证据

原生 DSH 中，两个插件包在 8 题上都给出了相同的选项，答对第 2、5、7 题。比较 [RC16](baseline.json) 和 [RC17](candidate.json) 的原始注入文本，可以看到相同分数掩盖了证据差异。

- 第 1 题需要检修期间的临时送件地点，两版都只提供了常规地点。第 3 题提供了选音乐的规则，缺少本期剪辑师的名字。第 6 题问的是换老师之前的时间，两版都只给了变更后的时间。这三题的注入文本不足以还原正确答案。
- 第 5 题问改期后的时间。RC16 注入前后两条，RC17 只注入旧时间，[Mem0](mem0-native.json) 的两条英文记忆也没有新时间。三个系统都选对了。把这题算进首次答对数符合协议，但不能据此认定 RC17 或 Mem0 已找回新时间。
- 第 4 题提供的原话写明谁负责捐赠品登记，模型却选了两人共同负责。第 8 题只说陈舟养了绣球，模型把这条信息套给了周澄。原生流程既要检索到相关证据，也要让模型正确区分人物和未知事实。

统一预算后，[RC16 引文](evidence-baseline.json) 与 [RC17 引文](evidence-candidate.json) 的 8 个场景内容逐字一致，每题各取到一条。[Mem0](evidence-mem0.json) 每题取到两条，部分是英文或中英混合表述。比如第 3 题两条都在说片头音乐由剪辑师选，仍缺少姓名。证据预算相同只限定条数和长度上限，并不保证实际长度或信息量相同。

第 3 题也解释了两个插件等预算成绩的差距。[RC16 会话](budget-baseline.json) 选 A，[RC17 会话](budget-candidate.json) 选 B。两次 DSH 会话接收的引文都缺少姓名，只有前者选对。Mem0 两次 DSH 测试的引文也逐字相同，[等预算会话](budget-mem0.json) 在第 5、7 题给出的选项却与原生流程不同。这里无法把分数波动归因于检索能力的变化。

在共享读者复核中，两版插件都答对了第 2、4、7、8 题，Mem0 答对了第 2、4、8 题。唯一拉开分数的是第 7 题，问的是自己杯子的颜色。插件保留了“我的保温杯是墨绿色的”，Mem0 检索结果里只有他人杯子的具体颜色。还需更多独立题目判断这种差异是否稳定。

## 评测方法

本轮使用 8 个新编的虚构场景，每题两次陈述和一次新会话提问。每题有四个选项，A、B、C、D 各有两题正确。输入、金标、主指标和两个补充指标的协议在第一次模型调用前随提交 `f2ea37e` 封存。RC17 候选包另行固定，答题结果和场景细节在候选包冻结后才向开发者汇报。[输入](cases.json) · [答案](gold.json) · [主协议](protocol.json) · [补充协议](budget-protocol.json) · [候选锁](candidate-lock.json)

- 真实 DSH 原生流程使用独立 profile 和工作区。每个插件在每题中启动两个会话接收陈述，第三个会话作答。Mem0 OSS 3.3.1 为每个场景使用不同的用户标识，分两次调用原生 `Memory.add` 并启用 `infer:true`。用问题查询前两条记忆，经适配器给 DSH 作答。插件采用各自安装包的中文本地配置，原生注入长度可能不同。
- 统一证据预算时，重用上述写入。两版插件按第二条陈述之后 1 毫秒的时点，调用各自的 `selectMemory` 和 `responseContext`。检索只用问题和本地向量服务。Mem0 重用首次检索结果。按返回顺序选择至多两条，每条截取前 160 个 Unicode 码点。三个系统通过同一适配器在独立 DSH 会话中作答。
- 共享读者复核直接将上述限长证据交给本地 Qwen，沿用 C³-D 本地选择题的提示和格式。温度设为 0，随机种子为 42，输出约束为单个选项字母。完整请求的 SHA-256 相同就复用同一份首次回答，避免因 DSH 会话上下文或多次解码得到不同结论。[请求格式](../c3-holdout-v10/score-default.py) · [共享读者](shared-reader.mjs)

三项指标共用同一批题。原生流程衡量实际宿主的回答，两个补充指标观察相同证据上限及同一读者下的差异。按首次最终回答的完整选项计分，SDK 写入错误和无效格式均计错。插件引文文件中的 `writes` 表示陈述的次序，Mem0 对应字段表示 SDK 每次写入所返回的记忆条数。

## 复跑

使用 Node.js 24、DSH CLI 0.2.2-rc.5 和 `bench` 下的锁定依赖。按[本地模型服务设置](../c3-holdout-v7/README.md)在 19872、19942、19945 分别启动中文 BGE、Qwen2.5-1.5B-Instruct Q5_K_M 最终读者及同权重的 16K 提取器。将 `DSH_CLI_JS` 指向 CLI 的 `lib/bin.js`，`$baseline` 和 `$candidate` 分别指向与协议和候选锁匹配的归档。下列命令在仓库根目录执行。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v3'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('desktop-v3-' + [guid]::NewGuid().ToString('N'))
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
node bench/desktop-core-v3/shared-reader.mjs --run $run
Remove-Item Env:DESK_CORE_SUITE
Remove-Item Env:DESK_CORE_EXTRACTION
```

离线核验共享读者时，执行 `node bench/desktop-core-v3/shared-reader.mjs --verify`。该命令从公开引文重建所有请求和摘要，核对相同请求的回答是否一致，并逐条重新计分。前两个指标可将 `$run` 指向本目录并另选输出文件名，使用上述两条 `compare.mjs` 命令重新计分。
