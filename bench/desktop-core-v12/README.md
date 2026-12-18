# 第十二轮独立中文简答

[真实 DSH 首答](summary.json)中，RC29 答对 7/18，RC28 和 Mem0 OSS 3.3.1 各答对 4/18。RC29 比 Mem0 多答对 3 题，两侧精确 McNemar 检验 p = 0.453。样本结果不能证明跨模型或跨题型稳定领先。

| 真实 DSH 首次最终回答 | 更新 /6 | 跨记录推理 /6 | 稳定事实与未知 /6 | 合计 /18 | 其中正确拒答 /2 | 平均注入字符 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [RC29](candidate.json) | 2 | 1 | 4 | 7 | 1 | 57.1 |
| [RC28](baseline.json) | 0 | 1 | 3 | 4 | 2 | 56.1 |
| [Mem0 OSS](mem0-native.json) | 1 | 0 | 3 | 4 | 2 | 141.3 |

RC29 和 Mem0 同时答对 2 题，RC29 单独答对 5 题，Mem0 单独答对 2 题，同时答错 9 题。没有丢弃空检索或失败样本。三组均无空答，Mem0 SDK 接受全部 36 次写入。插件在第 14 题从两段消息找出课程所在厅名，但也把单盆的数量当总数，把音箱的续航当耳机的续航。第 05 题的“周六了”不匹配预先固定的整句格式，未补分。第 18 题，证据中已有“榉木”，宿主仍回答“不知道。”。

## 设计和限制

[第十一轮](../desktop-core-v11/README.md)的题目存在评分错误。本轮重新独立出题，沿用先前锁定的 RC29 安装包，评分前先验证每条正则接受自己的标准答案且不接受空答。两轮不合并。

1. `da09a6a` 构建 RC29，`7b92aa9` 先锁定该包。独立出题者未查看项目代码、历史题目或结果。`db99494` 固定本轮[新题](cases.json)、[标准答案](gold.json)、[协议](protocol.json)和[安装包哈希](candidate-lock.json)。每题含两条独立陈述与一道简答题，没有选项。每题独立工作区，插件每次输入和最终提问均使用不同的 DSH 会话。
2. 每组通过 DSH 0.2.2-rc.5、同一中文短答指令和本地 Qwen2.5-1.5B-Instruct Q5_K_M 作答，上下文 8192，主回答上限 64 token。不同记忆方案允许采用各自原生回答路径。RC29 中文预设在符合条件的简短拒答后，允许同一模型额外提取一次原文片段，最多 32 token。端到端比较没有控制总调用次数或总计算成本。
3. Mem0 使用 `mem0ai@3.3.1` OSS 的 `Memory.add` 两次，`infer:true`。抽取用同一模型，上下文 16384，输出上限 2048 token。隔离用户，仅用当前问题调用一次 `Memory.search`，原生排名前两条原样注入。[写入及检索结果](extraction.json)与每条最终输入交叉核对。语义检索使用本地 BGE-small-zh-v1.5。
4. 取第一次 DSH final，去除首尾空白后匹配完整表达式。不得重试、过滤失败或按结果修改规则。RC30 及以后见过题目，只报告为开发回放。

## 同一阅读提示的补充对照

使用[统一阅读脚本](../desktop-core-v1/matched-reader.mjs)，把两组当时实际注入的完整文本交给同一个本地 Qwen，每题每组各一次，按题交替顺序，温度 0，输出上限 64 token。不使用原生直接回答、二次读取或其他工具。[RC29 证据答对 12/18，Mem0 证据答对 6/18](matched-reader.json)。这项诊断移除了 DSH 的其余上下文和回答路径，单独衡量同一阅读方式下两组证据的可用性。提示使用中文，Mem0 部分证据使用英文。不能将该结果算作真实首答或纯检索准确率。

## 复核与重跑

已有报告只需 Node.js 24，运行 `node bench/desktop-core-v1/verify-rc29.mjs`。独立调用模型需完整 Git 历史、npm 11.16.0、Python 3.12+、`npm ci --prefix bench` 和[第七轮同样的三个本地服务](../desktop-core-v7/README.md)。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。下列命令使用新的输出目录，不覆盖已有报告。

```powershell
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v12'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 28 $run
python bench/desktop-core-validation/repack.py 29 $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.28.tgz'
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.29.tgz'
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
