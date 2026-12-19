# DSH 中文首答 · 第十七轮

[12 道跨记录推理题](cases.json) · [冻结协议](protocol.json) · [判分规则](gold.json) · [配对结果](summary.json) · [RC38 验收](../desktop-core-validation/RC38.md)

**RC38 和 RC37 都答对 4/12，答对的是同四题。** 两版逐题注入的证据完全相同。三道时间或数量题，三组首答都没答对。

| 真实 DSH 首答 | 关系映射 | 排序比较 | 时间或数量 | 总分 |
| --- | ---: | ---: | ---: | ---: |
| [RC38](candidate.json) | 2/6 | 2/3 | 0/3 | **4/12** |
| [RC37](baseline.json) | 2/6 | 2/3 | 0/3 | **4/12** |
| [Mem0 OSS 3.3.1 自动抽取](mem0-native.json) | 0/6 | 0/3 | 0/3 | 0/12 |

RC38 相对 Mem0 独对 4 题、独错 0 题，双侧精确 McNemar 检验 p = 0.125。与 RC37 比较，p = 1。样本很小，无法确认稳定优势。**本轮新题成绩只适用于冻结的 RC38 候选包。** [RC39 和 RC40 再答这批题](../desktop-core-validation/RC39.md)属于已知题回放。

## 错在哪里

- **缺少时间依据。** 第 7 题问夜班大巴开了多久。RC38 只提示记录没有给出“长度或高度”，没有把发车和抵达时间交给读者。
- **拿到两句，仍然答偏。** RC38 有 7 题收到两条完整原话，其中只答对 3 题。第 11 题问修好了谁的伞，回答说修好了折叠伞，漏掉了主人小桑。
- **拒答也要看引文。** Mem0 首答 12 次都说“不知道”。[共享读者诊断](matched-reader.json)把两组实测引文交给同一 Qwen，用统一短提示各读一次。Mem0 得 4/12，RC38 得 5/12。引文中仍有可用信息，首答分数保留不变。

### 事后对照 · Mem0 直接保存原话

查看首轮[自动抽取](extraction.json)和参考组首答后，另行制定了[原文对照协议](control-protocol.json)。改用 `infer: false` 写入，其余检索、DSH 回答和判分设置不变。[12 题都取回了两条完整原话](extraction-raw.json)，每题引文均与主测不同，因此全部取新的首次回答，无复用、无删题。[原文模式首答](mem0-raw.json)为 **0/12**。仅跳过抽取，在这批题上没有提高得分。

## 测试顺序

每题都要合用两条记录。插件在两个独立会话中分别写入，再开新会话提问。Mem0 每题隔离用户，分两次以 `infer: true` 写入，只用问题检索，按原序提供前两条完整结果。三组均使用 DSH `0.2.2-rc.5`、Qwen2.5-1.5B-Instruct Q5_K_M、中文 BGE 和相同的简答指令。首个最终回答去除首尾空白后按预设正则完整匹配。空答和写入失败计错。

出题人参与过早期版本工作，出题时没有查看 RC38 的实现、测试或预测。项目先[冻结题目与协议](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/commit/5325e11)，再依次启动 Mem0 和 RC37 两个参考组。RC37 运行期间[锁定 RC38 包与协议哈希](candidate-lock.json)。锁定前未向候选开发者披露题目、答案、预测或成绩。参考组完成后才跑 RC38，最后进行共享读者诊断。

## 复核与重跑

从仓库根目录用 Node.js 24 离线重算首答总分与配对检验，无需模型服务。末行返回 `True` 表示输出与 [summary.json](summary.json) 逐字节一致。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v17'
$v = 'bench/desktop-core-v17'
$out = Join-Path $env:TEMP ('v17-' + [guid]::NewGuid().ToString('N') + '.json')
node bench/desktop-core-v1/compare.mjs "$v/mem0-native.json" "$v/baseline.json" "$v/candidate.json" $out
(Get-FileHash $out).Hash -eq (Get-FileHash "$v/summary.json").Hash
```

重新调用模型需完整 Git 历史、Node.js 24、npm 11.16.0、Python 3.12+、`npm ci --prefix bench` 和[第七轮的三个本地服务](../desktop-core-v7/README.md)。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。下列命令使用全新目录，事后原文对照放在最后。

```powershell
Remove-Item Env:DESK_CORE_INTERRUPTED -ErrorAction SilentlyContinue
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v17'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 37 $run
python bench/desktop-core-validation/repack.py 38 $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.37.tgz'
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.38.tgz'
$baseSha = (Get-FileHash $baseline).Hash.ToLowerInvariant()
$sha = (Get-FileHash $archive).Hash.ToLowerInvariant()
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction.json'
node "$driver/extract.mjs" "$run/extraction.json"
node "$driver/host.mjs" mem0 $baseline $baseSha "$run/mem0-native.json"
node "$driver/host.mjs" baseline $baseline $baseSha "$run/baseline.json"
node "$driver/host.mjs" candidate $archive $sha "$run/candidate.json"
node "$driver/compare.mjs" "$run/mem0-native.json" "$run/baseline.json" "$run/candidate.json" "$run/summary.json"
node "$driver/matched-reader.mjs" $run "$run/matched-reader.json"

# 事后原文对照
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction-raw.json'
node "$driver/extract.mjs" "$run/extraction-raw.json" --verbatim
node "$driver/host.mjs" mem0-raw $baseline $baseSha "$run/mem0-raw.json" "$run/mem0-native.json"
Remove-Item Env:DESK_CORE_EXTRACTION
Remove-Item Env:DESK_CORE_SUITE
```
