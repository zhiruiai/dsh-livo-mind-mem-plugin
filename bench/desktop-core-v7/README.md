# 第七轮中文桌面记忆对照

**RC24 首答 6/16，Mem0 OSS 3.3.1 首答 7/16。RC24 在这组独立四选一题上未达到领先目标。** 两组共同答对 6 题，Mem0 单独答对 1 题，RC24 没有单独答对的题。另有 9 题都错了，配对双侧精确 p = 1。

| 场景 | RC24 | RC22 | Mem0 完整记录 |
| --- | ---: | ---: | ---: |
| 跨会话关联 | 2/4 | 1/4 | 2/4 |
| 更改安排 | 2/4 | 2/4 | 2/4 |
| 多人分工与归属 | 1/4 | 1/4 | 1/4 |
| 条件或信息不足 | 1/4 | 2/4 | 2/4 |
| **首次答对** | **6/16** | **6/16** | **7/16** |

上表按协议将原始标签“多人物分工”和“复杂实体与时间归属”合为一组，将“条件与例外”和“信息不足或冲突需要拒答”合为一组。分组不改变总分。

## 看三道原题

- 第 1 题给了两条信息。先讲海边日出是尾号 37 的胶卷，再说柜子里四格底片按 35、73、37、53 排列。RC24 和 Mem0 均答对第三格。
- 第 14 题只知道两件快递合计 30 元，单独价格缺失。Mem0 和 RC22 选择了“还算不出单独这一件的运费”。RC24 只给了读者第一条原话，读者选择 15 元。两笔金额相等没有依据。此题是两系统唯一出现正确性差异的题。后续针对合计金额的修复与固定回归见[验证记录](../desktop-core-validation/RC23.md)。
- 第 16 题是游泳次卡扣费。RC24 完整找回了扣费规则和使用记录，仍未算出剩下 5 次的正确结果。三组都选错。

两版插件有 4 题引文不同，2 题最终答案不同，恰好一得一失。两版在第 12 题未注入记忆。三组没有格式错误或原生写入失败。Mem0 完成 32 次抽取，每题传入读者的内容都已与两条原生结果逐字核对。RC24、RC22、Mem0 平均注入约 91、91、194 个 Unicode 码点。

## 实验方法

输入为 16 道独立编写的中文四选一题。每类 4 题，涵盖多人分工与归属、变更安排、两条事实关联、条件例外与信息不足。每个正确字母恰好出现 4 次。出题者仅以第六轮的题目和答案作格式与去重参考，未查看插件实现。先提交 RC24 实现 `8298677`，再于 `0b01910` 同时提交[输入](cases.json)、[答案](gold.json)、[规则](protocol.json)和[候选包摘要](candidate-lock.json)。新题从未用于这次候选包开发。

- RC22 与 RC24 各安装到独立的 DSH 0.2.2-rc.5 配置中。每题一个工作区，先后两次录入用户陈述，再在第三个全新会话中问一次。两版均加载中文本地预设。
- Mem0 OSS 3.3.1 每题一个用户标识。两次 `Memory.add` 使用 `infer:true`，Qwen 自动抽取，检索用 BGE-small-zh-v1.5、512 维、本地向量库。一次 `Memory.search` 只输入问题。[适配器](../desktop-core-v1/adapter.mjs)把排名前二的完整内容按原顺序交给同一 DSH，不限制两条记录的字符数。[上一轮](../desktop-core-v6/README.md)比较的三种 Mem0 设置中，这种设置的首答分数最高。
- 三组最终答题均用同一 DSH CLI、本地 Qwen2.5-1.5B-Instruct Q5_K_M、同一提问、系统指令和选项顺序。插件可以决定其引文和呈现方式。选项只交给最终读者。记录每次真实注入和 DSH 唯一的 final 事件。去掉首尾空白后，首答必须与正确大写字母完全一致。写入失败、无效格式和空检索都保留在分母中。
- 采用配对精确双侧 McNemar 检验。测量的是指定本地模型和配置下的端到端表现。小样本、合成场景和模型生成的波动都会影响差值。该结果不能代表公开排行榜、Mem0 托管服务或其他模型。

[RC24 逐题记录](candidate.json) · [RC22 逐题记录](baseline.json) · [Mem0 原生抽取与检索](extraction.json) · [Mem0 逐题记录](mem0-native.json) · [主测汇总](summary.json)

## 仅复核分数

在仓库根目录运行。读取已保存的首答，无需下载模型。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v7'
$r = 'bench/desktop-core-v7'
$out = Join-Path $env:TEMP ('v7-' + [guid]::NewGuid().ToString('N') + '.json')
node bench/desktop-core-v1/compare.mjs "$r/mem0-native.json" "$r/baseline.json" "$r/candidate.json" $out
if ((Get-FileHash $out).Hash -ne (Get-FileHash "$r/summary.json").Hash) { throw 'Score mismatch' }
Remove-Item Env:DESK_CORE_SUITE
```

## 重新运行真实 DSH

使用完整 Git 历史、Node.js 24、npm 11.16.0、Python 3.12+ 和 `bench/node_modules` 中的 mem0ai 3.3.1。按[本地服务说明](../c3-holdout-v7/README.md)准备 BGE 向量服务 19872、Qwen 读者 19942。另用同一权重启动 19945 为 Mem0 提供 16384 上下文的 OpenAI 兼容抽取端点，输出上限 2048。最终读者上下文为 8192，作答上限为 64。测试时读者和抽取端点均在本机运行。下列 `$cli5` 指向已安装的 DSH 0.2.2-rc.5 的 `lib/bin.js`。每次生成使用新目录，切勿覆盖旧的首答。

```powershell
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v7'
$version = 24
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 22 $run
python bench/desktop-core-validation/repack.py $version $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.22.tgz'
$archive = Join-Path $run "dsh-mind-mem-plugin-0.13.0-rc.$version.tgz"
$baseSha = (Get-FileHash $baseline).Hash.ToLowerInvariant()
$sha = (Get-FileHash $archive).Hash.ToLowerInvariant()
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction.json'
node "$driver/extract.mjs" "$run/extraction.json"
node "$driver/host.mjs" mem0 $baseline $baseSha "$run/mem0-native.json"
node "$driver/host.mjs" baseline $baseline $baseSha "$run/baseline.json"
node "$driver/host.mjs" candidate $archive $sha "$run/candidate.json"
node "$driver/compare.mjs" "$run/mem0-native.json" "$run/baseline.json" "$run/candidate.json" "$run/summary.json"
Remove-Item Env:DESK_CORE_EXTRACTION
Remove-Item Env:DESK_CORE_SUITE
```

Mem0 组校验传入的 RC22 包哈希，只加载 Mem0 适配器。不同执行环境下独立生成的回答可能不同。检查已公布的分数应使用上一节的离线方法。
