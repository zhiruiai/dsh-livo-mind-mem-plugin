# 第十三轮独立中文简答

[真实 DSH 首答](summary.json)中，RC33 答对 **7/18**，Mem0 OSS 3.3.1 答对 **2/18**，RC32 答对 **8/18**。RC33 多于 Mem0 五题，配对双侧精确 McNemar p = 0.0625。RC33 少于 RC32 一题，p = 1。独立新题没有显示 RC33 对上一版本的提升。每组都有一题因本地服务中断记错。

| 方案 | 更新 /6 | 跨记录推理 /6 | 稳定事实及未知 /6 | 合计 /18 | 两道未知中答对 | 平均注入字符 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [RC33](candidate.json) | 3 | 1 | 3 | 7 | 2 | 59.9 |
| [RC32](baseline.json) | 3 | 2 | 3 | 8 | 2 | 59.0 |
| [Mem0 OSS](mem0-native.json) | 0 | 0 | 2 | 2 | 2 | 128.0 |

RC33 和 Mem0 同时答对两题，均为应拒答的问题。其余 16 题中 RC33 单独答对五题，同时答错十一题。该 Mem0 配置所有非空首答都表示不知道，虽然注入内容中有可用信息，包括第 01 题的名字“栗子”。结果受小模型、跨语言证据和 DSH 提示影响，不能推断 Mem0 检索不到事实。也不能从这 18 题推断普遍领先或商用正确率。

## 中断与完整性

三次空答均来自本机模型服务连接失败。RC32 第 12 题第一次输入时失败，Mem0 第 07 题与 RC33 第 17 题在回答时失败。保留原始已完成记录，每组只继续尚未启动的后续题，没有重答中断题。报告用 `transportFailure` 标出失败阶段。原始会话及本机路径留在本地。

- 主结果包含全部 18 题。即使把 Mem0 这次中断算对，它最多为 3/18。若只把 RC33 中断题算对，RC33 为 8/18，与 RC32 实际得分持平。
- 同时去掉这三个题号，三组全程完成的共同 15 题中，RC33 为 **6/15**，RC32 为 **7/15**，Mem0 为 **2/15**。离线核对脚本从逐题记录计算该项，仅用于判断中断的影响。

## 为什么有证据还会答错

六道推理题中，RC33 和 RC32 均将两条原始输入完整带入六次提问。第 02 题 RC33 混淆了三楼的陶艺工坊与二楼的木工教室，第 11 题没有将“周二的第二天”算成星期三。第 07 题给出一段含有“工具箱”的原话，超出冻结的整句短答格式，仍判错。第 06、09 题 RC32 和 RC33 注入的证据逐字相同，首答却不同。不能仅从分数变化归因于检索代码。

[统一短提示诊断](matched-reader.json)用两组实际注入的证据、相同中文提示与同一模型各生成一次，按题交替顺序，温度 0，最多 64 token。两个回答阶段中断的样本仍有证据，照常纳入诊断。RC33 证据答对 **14/18**，Mem0 证据答对 **5/18**。RC33 未中断的 17 题里，短提示单独答对八题，DSH 单独答对一题。短提示把小乔的乐器颜色误当成用户的颜色，DSH 在此题正确拒答。此项移除了 DSH 其余上下文及原生回答逻辑，不能替代主结果。

## 设计

1. 出题者未接触系统、既往测试和预测。`ce5b176` 固定[题目](cases.json)、[答案](gold.json)及[评分协议](protocol.json)。`616c0ed` 构建 RC33，`fa826f6` [锁定安装包](candidate-lock.json)后才查看新题、答案及预测。每题两次独立输入，再开一个会话提问，逐题隔离工作区。
2. 每组使用 DSH 0.2.2-rc.5、同一中文简答指令、本地 Qwen2.5-1.5B-Instruct Q5_K_M、8192 上下文、64 token 主回答上限和 BGE-small-zh-v1.5。插件使用中文本地预设，允许按原生逻辑直接给出已核对答案，或在符合条件的拒答后用同一模型另提取一次。未对齐各组总调用次数和计算开销。
3. Mem0 OSS 3.3.1 逐题隔离用户，用 `Memory.add` 和 `infer:true` 完成全部 36 次写入。抽取使用同模型，16384 上下文，2048 token 输出上限。仅用问题执行一次 `Memory.search`，按原序注入前两条完整结果。[SDK 记录](extraction.json)与 DSH 实际输入逐题核对。部分抽取结果为英文。
4. 去除首次最终答案首尾空白，按冻结表达式整句判分。空答和写入失败均记错，不重试刷分。以后使用本题集的版本只能报告为开发回放。

## 复核与重跑

已有报告只需 Node.js 24，运行 `node bench/desktop-core-v1/verify-rc29.mjs`。独立调用模型需完整 Git 历史、npm 11.16.0、Python 3.12+、`npm ci --prefix bench` 和[第七轮同样的三个本地服务](../desktop-core-v7/README.md)。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。下列命令使用新的输出目录，不覆盖已有报告。

```powershell
Remove-Item Env:DESK_CORE_INTERRUPTED -ErrorAction SilentlyContinue
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v13'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 32 $run
python bench/desktop-core-validation/repack.py 33 $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.32.tgz'
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.33.tgz'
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
