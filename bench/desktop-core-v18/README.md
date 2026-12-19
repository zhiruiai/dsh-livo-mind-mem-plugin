# DSH 中文首答 · 第十八轮

[12 道新题](cases.json) · [冻结协议](protocol.json) · [判分规则](gold.json) · [配对结果](summary.json) · [上一轮](../desktop-core-v17/README.md)

**三组首答均为 0/12。** RC41 在 9 道题中带回了两条完整原话，RC40 有 7 道。多找回的两组时间记录没有转化为正确答案。

| 真实 DSH 首答 | 同日或跨日时长 | 日常数量与费用 | 总分 | 回答“不知道” |
| --- | ---: | ---: | ---: | ---: |
| [RC41](candidate.json) | 0/6 | 0/6 | 0/12 | 10 次 |
| [RC40](baseline.json) | 0/6 | 0/6 | 0/12 | 10 次 |
| [Mem0 OSS 3.3.1 自动抽取](mem0-native.json) | 0/6 | 0/6 | 0/12 | 12 次 |

本轮专门追查上一轮暴露的时间与数量问题，每题都要合用两条记录。RC41 与两个参考组逐题正误相同，双侧精确 McNemar 检验均为 p = 1。12 道定向题不足以判断三套系统的整体能力是否相当。

## 引文与计算

- **只拿到一条记录。** 第 2 题问卖掉多少书签，两版插件只带回收摊时剩下的 14 枚，首答都给了剩余量。还要知道出摊时有 3 扎、每扎 20 枚，才能算出卖掉 46 枚。第 6 题也只带回完工记录，两版都把完工时刻 `16:55` 当成了工时。
- **两条原话都在，仍然拒答。** 第 10 题的行李寄存和第 12 题的跨夜停水，RC40 都提示记录缺少“长度或高度”。RC41 给出了两条原话，起止时刻齐全，两次仍答“不知道”。其余 10 题两版注入的证据逐字相同。
- **换用统一短提示。** [共享读者](matched-reader.json)让同一 Qwen 分别重读 Mem0 和 RC41 实际注入的材料。两组都只答对第 1 题，从 09:18 等到 09:47，共 29 分钟。诊断成绩各为 1/12，首答分数保留不变。

## 盲测流程

出题人参与过早期版本工作，出题时未查看 RC41 实现、测试或预测。按[协议](protocol.json)，输入冻结后可先运行参考组。开发者在候选锁定前未获知题目、答案、预测或成绩。

| 2026 年 12 月 19 日（UTC+8） | 实际运行顺序 |
| --- | --- |
| 22:40 | [冻结题目、答案与协议](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/commit/a8eb816) |
| 22:42–22:50 | [Mem0 自动抽取](extraction.json) |
| 22:48 | [锁定 RC41 归档与协议哈希](candidate-lock.json) |
| 22:50–22:53 | Mem0 首答 |
| 22:50–22:59 | RC41 首答，在 Mem0 首答开始后启动 |
| 22:53–23:01 | RC40 首答，在 Mem0 首答结束后启动 |
| 23:01 | 三方比较与共享读者诊断 |

插件每题分两个会话写入，再开新会话提问。Mem0 每题隔离用户，以 `infer: true` 分两次写入，仅用问题检索，按原序保留前两条完整结果。三组共用 DSH `0.2.2-rc.5`、Qwen2.5-1.5B-Instruct Q5_K_M、中文 BGE 和相同的简答指令。首个最终回答去除首尾空白后按冻结正则完整匹配。全部 36 次首答非空，无写入失败、删题或重试。多项测试共用本地服务，表中时间只用于核对顺序。

## 复核与重跑

从仓库根目录用 Node.js 24 离线重算总分与配对检验。末行返回 `True` 表示结果与 [summary.json](summary.json) 逐字节一致。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v18'
$v = 'bench/desktop-core-v18'
$out = Join-Path $env:TEMP ('v18-' + [guid]::NewGuid().ToString('N') + '.json')
node bench/desktop-core-v1/compare.mjs "$v/mem0-native.json" "$v/baseline.json" "$v/candidate.json" $out
(Get-FileHash $out).Hash -eq (Get-FileHash "$v/summary.json").Hash
```

重新调用模型需完整 Git 历史、Node.js 24、npm 11.16.0、Python 3.12+、`npm ci --prefix bench` 和[三个本地服务](../desktop-core-v7/README.md)。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。下列命令按首答启动顺序串行重跑，使用全新输出目录。

```powershell
Remove-Item Env:DESK_CORE_INTERRUPTED -ErrorAction SilentlyContinue
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v18'
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 40 $run
python bench/desktop-core-validation/repack.py 41 $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.40.tgz'
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.41.tgz'
$baseSha = (Get-FileHash $baseline).Hash.ToLowerInvariant()
$sha = (Get-FileHash $archive).Hash.ToLowerInvariant()
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction.json'
node "$driver/extract.mjs" "$run/extraction.json"
node "$driver/host.mjs" mem0 $baseline $baseSha "$run/mem0-native.json"
node "$driver/host.mjs" candidate $archive $sha "$run/candidate.json"
node "$driver/host.mjs" baseline $baseline $baseSha "$run/baseline.json"
node "$driver/compare.mjs" "$run/mem0-native.json" "$run/baseline.json" "$run/candidate.json" "$run/summary.json"
node "$driver/matched-reader.mjs" $run "$run/matched-reader.json"
Remove-Item Env:DESK_CORE_EXTRACTION
Remove-Item Env:DESK_CORE_SUITE
```
