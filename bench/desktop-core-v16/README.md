# DSH 中文首答 · 第十六轮

[主文档](../../README.md#公开测评) · [逐题首答](candidate.json) · [配对比较](summary.json) · [宿主验收](../desktop-core-validation/RC37.md)

| 系统 | 更正 | 跨记录推理 | 稳定与未知 | 首答得分 |
| --- | ---: | ---: | ---: | ---: |
| RC37 | 2/3 | 0/6 | 3/3 | **5/12** |
| RC36 | 1/3 | 0/6 | 3/3 | 4/12 |
| Mem0 OSS 3.3.1 | 0/3 | 0/6 | 1/3 | 1/12 |

**两版插件的 12 份注入证据逐字相同。** 唯一的计分差异出现在第 2 题。RC36 回答“快递应放在快递柜。”，RC37 回答“快递该放快递柜。”。[预设规则](gold.json)接受“应该”和“该”，漏掉了单字“应”。两者都给出了正确地点。原始分数保留不动，仅将这一处按语义接受，两版都是 5/12。

相对 Mem0，RC37 独对 4 题、独错 0 题，双侧精确 McNemar 检验 p = 0.125。相对 RC36，RC37 独对 1 题、独错 0 题，p = 1。样本小，不能确认稳定优势。三组都答对了唯一的未知题，Mem0 的 24 次写入中有一次没有返回任何记忆，三组首答均非空。

## 从证据到答案

- **第 1 题**提供了两条两两比较，模型答成了票数最多的口味，题目问的是第二名。第 4 题给出了总价和平摊关系，模型仍然拒答。六道推理题中有五道同时拿到两条完整原文，三组推理题得分均为 0/6。
- **第 8 题**只找到了搭档的排练时间，缺少自己的可用时段，无法计算两人的共同时间。
- **共享读者诊断**使用同一 Qwen 和短提示，分别阅读 Mem0 与 RC37 的实测证据，结果为 3/12 和 6/12。此步骤不包含完整宿主提示，也不替换原始首答。[复核记录](matched-reader.json)

## 测试范围

[12 道题](cases.json)全部为项目自建，每题先写入两条记录，再在独立会话提问。6 道考查跨记录推理，3 道考查更正，另有 2 道稳定事实和 1 道应拒答。对[首个最终回答](candidate.json)去除首尾空白后，按[预先冻结的完整匹配规则](gold.json)计分。无效输出、缺少证据和写入失败均保留在分母中。

三组都用 DSH `0.2.2-rc.5`、Qwen2.5-1.5B-Instruct Q5_K_M、中文 BGE 和相同的简短回答指令。插件使用中文本地预设。Mem0 OSS 3.3.1 对每条输入分别用 `infer: true` 写入，提问时取回原序的前两条，不截断。[抽取与检索](extraction.json) · [Mem0 首答](mem0-native.json) · [RC36 首答](baseline.json)

### 冻结顺序

[协议与题目](protocol.json)先于候选包冻结。出题者参与过本项目早期工作，出题时没有查看 RC37 的实现和预测。为并行安排，本次参考组的抽取和部分推理在[锁定候选包](candidate-lock.json)之前启动。这与协议中“推理前锁定”的严格顺序有差别。开发者在锁定前未查看新题、答案或参考组预测，RC37 所有推理均在锁定后开始。这里按项目内部新题报告，不作为独立第三方盲测。

## 复核与重跑

已有报告只需 Node.js 24，运行 `node bench/desktop-core-v1/verify-rc29.mjs`。独立调用模型需完整 Git 历史、npm 11.16.0、Python 3.12+、`npm ci --prefix bench` 和[第七轮同样的三个本地服务](../desktop-core-v7/README.md)。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。下列命令使用新的输出目录，不覆盖已有报告。

```powershell
Remove-Item Env:DESK_CORE_INTERRUPTED -ErrorAction SilentlyContinue
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v16'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 36-ack $run
python bench/desktop-core-validation/repack.py 37 $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.36.tgz'
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.37.tgz'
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
