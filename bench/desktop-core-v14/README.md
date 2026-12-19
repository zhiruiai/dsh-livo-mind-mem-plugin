# 第十四轮独立中文简答

[首次最终回答](summary.json)中，RC34 答对 **11/24（45.8%）**，RC33 为 **9/24（37.5%）**，Mem0 OSS 3.3.1 为 **4/24（16.7%）**。三组均完成所有题目，均无空答或写入失败。RC34 比 Mem0 多答对 7 题，配对双侧精确 McNemar p = 0.0391。RC34 比 RC33 多答对 2 题，p = 0.625。以上为本轮单独比较，未校正历轮试验或多重比较。

| 系统 | 更新 /8 | 推理 /8 | 稳定事实与未知 /8 | 总分 /24 | 应拒答的两题 | 平均注入字符 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [RC34](candidate.json) | 4 | 2 | 5 | 11 | 2 | 59.9 |
| [RC33](baseline.json) | 3 | 1 | 5 | 9 | 2 | 59.9 |
| [Mem0 OSS 3.3.1](mem0-native.json) | 0 | 0 | 4 | 4 | 2 | 152.3 |

RC34 与 Mem0 同时答对 3 题，只有 RC34 答对 8 题，只有 Mem0 答对 1 题，同时答错 12 题。去掉两道应拒答题，RC34、RC33、Mem0 分别答对 9、7、2 道可答题，共 22 道。这里的可答题统计仅作分解，主结果仍以 24 题为分母。

### 分差来自哪里

RC33 和 RC34 对全部 24 题注入的内容逐字相同。第 03 题 RC34 答出了收纳地点“卧室衣柜”，第 01 题却没能给出薄荷的名字“小满”。第 15、17 题，RC33 的“我习惯用左手拿筷子”“浪花每天开六小时。”都含有正确事实，RC34 的“左手”“六小时”符合事先冻结的短答格式。两个版本在这两题的得分差来自格式。本次实验不能区分回答逻辑改变与单次生成波动各自的影响。

八道推理题中 RC34 有七题的注入内容逐字包含两条原话，只答对其中两题。第 20 题看到 300 元预算和 180 元支出，却没有算出还可用 120 元。第 10 题只注入课程开始时间，缺少时长。更新题也有取旧值的问题，第 07 题把切换前的“小鹤方案”当成当前输入法。实际接入应同时检查检索、原话是否完整以及最终回答，尤其要核对数字和改口。

## 同一阅读方式下的补充诊断

[统一阅读脚本](../desktop-core-v1/matched-reader.mjs)给双方使用同一条简短中文提示。逐题交替顺序，输入各自实际注入 DSH 的完整证据，温度 0，每组每题一次，最多 64 token。[短提示下的结果](matched-reader.json)为 RC34 证据 15/24、Mem0 证据 9/24。实际 DSH 首答中，RC34 正确拒答的第 18 题在短提示下答错。 该诊断移除了宿主的其余上下文及插件原生回答逻辑，不能替代首次最终回答或当作纯检索指标。

## 方法与范围

- 出题者未查看历史题目、项目代码及预测。`08c0b7e` 固定[24 道新题](cases.json)、[整句评分表达式](gold.json)和[协议](protocol.json)。每个类别八题，稳定事实中有两道无法从原话确定答案的题。两个参照组在冻结后即可开始。RC34 从 `50b4cc1` 打包，在 `0645b80` [锁定归档哈希](candidate-lock.json)后才查看这些题目、标准答案或预测。
- 每题独立工作区。插件使用中文本地预设，分两次 DSH 会话写入，再开新会话询问。三个系统均使用 DSH 0.2.2-rc.5、本地 Qwen2.5-1.5B-Instruct Q5_K_M 和 BGE-small-zh-v1.5。问题与简答指令一致，无选项，主模型上下文 8192，生成上限 64 token。插件可按原生逻辑直接回答已核实的事实，在符合条件的简短拒答后可用同模型再提取一次可见原文，最多 32 token。总生成次数和开销未对齐。
- Mem0 OSS 3.3.1 用独立用户、两次 `Memory.add`、`infer:true`，同模型抽取，上下文 16384，输出上限 2048。全部 48 次写入调用完成。用当前问题调用一次 `Memory.search`，原生前两条结果完整注入，逐条对照 [SDK 记录](extraction.json)。部分记忆为英文，阅读指令为中文。这里比较本机接入方式，结论不能外推至 Mem0 托管服务或其他语言模型。
- 只计第一次 DSH final。去掉首尾空白后，用预先固定的正则完整匹配。空答和写入失败均计错。没有按结果重跑或更改判分。每个答案为一次观察，样本量小。已知题回放、宿主测试与新题分开记录。

## 复核与重跑

已有报告只需 Node.js 24，运行 `node bench/desktop-core-v1/verify-rc29.mjs`。独立调用模型需完整 Git 历史、npm 11.16.0、Python 3.12+、`npm ci --prefix bench` 和[第七轮同样的三个本地服务](../desktop-core-v7/README.md)。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。下列命令使用新的输出目录，不覆盖已有报告。

```powershell
Remove-Item Env:DESK_CORE_INTERRUPTED -ErrorAction SilentlyContinue
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v14'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 33 $run
python bench/desktop-core-validation/repack.py 34 $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.33.tgz'
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.34.tgz'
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
