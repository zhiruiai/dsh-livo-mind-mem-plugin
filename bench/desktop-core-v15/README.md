# 真实 DSH 中文首答 · 第十五轮

**RC35 为 10/24，RC34 为 12/24，Mem0 OSS 为 2/24。** 本轮独立生成的中文题按首次最终回答打分。它和[公开题集](../../README.md#公开测评)的检索实验分别进行。三组均完成 24 题，未出现空答、SDK 写入失败或传输中断。

| 系统 | 更新 /8 | 跨记录推理 /8 | 稳定与未知 /8 | 首答 /24 | 平均注入字符 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [RC35](candidate.json) | 4 | 0 | 6 | 10 · 41.7% | 67.2 |
| [RC34](baseline.json) | 4 | 1 | 7 | 12 · 50.0% | 69.1 |
| [Mem0 OSS 3.3.1](mem0-native.json) | 0 | 0 | 2 | 2 · 8.3% | 174.4 |

三组都答对了两道应拒答题。在另外 22 题里，RC35、RC34 和 Mem0 分别答对 8、10、0 题。Mem0 完成 48 次抽取，每题都检索出两条结果。它在真实 DSH 提示下频繁拒答。这个结果不能用来判断 Mem0 没有检索到证据。

## 怎么理解差距

- [逐题配对](summary.json)中，RC35 和 Mem0 同时答对 2 题，仅 RC35 答对 8 题，仅 Mem0 答对 0 题，均答错 14 题。双侧精确 McNemar p = 0.0078125。RC35 对 RC34 则是 0 题独对、2 题独错，p = 0.5。样本小，多轮比较未校正。
- 两版插件有 19 题的注入文本相同。第 10 题问该坐几号车，RC35 给出了红蓝两队的乘车安排，未选定提问者所在的队。第 21 题已经看到猫的名字和习惯，仍然答了“不知道”。两题 RC34 均答对。
- 八道推理题中，RC35 有五题的注入文本逐字包含两条输入，五题全部未答对。第 06 题同时给出了“下午教木刻”和“只报了下午那场”，读者没能把课程与时段对应起来。
- [统一短提示诊断](matched-reader.json)取双方实际注入的完整证据，交替先后顺序，同一 Qwen 阅读器每份只读一次，温度 0，最多 64 token。RC35 为 14/24，Mem0 为 7/24。诊断移除了宿主其余上下文与插件原生回答路径，不能替换主测成绩。

## 控制条件

[题目](cases.json)与[判分规则](gold.json)由独立任务生成，出题时没有查看实现或此前的评测答案。[先冻结题目与协议](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/commit/a466703)，再[锁定 RC35 归档](candidate-lock.json)，之后才查看题目和作答。去掉首尾空白后以完整匹配判分，含正确词的长句可能失分。未因分数重试或修改判分。

每题使用两个独立的输入会话和一个新的提问会话。RC34、RC35 使用中文本地预设，允许插件的直接回答及有条件的拒答后提取。Mem0 OSS 以 `infer: true` 对两个输入分别调用 `Memory.add`，仅用问题检索，按原顺序注入前两条完整结果。[抽取与检索记录](extraction.json)

最终回答都经 DSH CLI 0.2.2-rc.5，使用本地 Qwen2.5-1.5B-Instruct Q5_K_M、8,192 上下文、64 token 上限和相同短答指令。三组的原生处理、模型调用次数和注入文本长度可以不同。结论仅适用于这些配置和样本。[完整协议](protocol.json)

## 复核与重跑

已有报告只需 Node.js 24，运行 `node bench/desktop-core-v1/verify-rc29.mjs`。独立调用模型需完整 Git 历史、npm 11.16.0、Python 3.12+、`npm ci --prefix bench` 和[第七轮同样的三个本地服务](../desktop-core-v7/README.md)。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。下列命令使用新的输出目录，不覆盖已有报告。

```powershell
Remove-Item Env:DESK_CORE_INTERRUPTED -ErrorAction SilentlyContinue
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v15'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 34 $run
python bench/desktop-core-validation/repack.py 35 $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.34.tgz'
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.35.tgz'
$baseSha = (Get-FileHash $baseline).Hash.ToLowerInvariant()
$sha = (Get-FileHash $archive).Hash.ToLowerInvariant()
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction.json'
node "$driver/extract.mjs" "$run/extraction.json"
node "$driver/host.mjs" mem0 $baseline $baseSha "$run/mem0-native.json"
node "$driver/host.mjs" baseline $baseline $baseSha "$run/baseline.json"
node "$driver/host.mjs" candidate $archive $sha "$run/candidate.json"
node "$driver/compare.mjs" "$run/mem0-native.json" "$run/baseline.json" "$run/candidate.json" "$run/summary.json"
node "$driver/matched-reader.mjs" $run "$run/matched-reader.json"
Remove-Item Env:DESK_CORE_EXTRACTION
Remove-Item Env:DESK_CORE_SUITE
```
