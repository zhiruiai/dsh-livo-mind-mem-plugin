# 第九轮中文跨会话首答

**18 道未用于开发的简答题，RC26 与 RC25 各 3/18，Mem0 OSS 3.3.1 为 2/18。** RC26 与 Mem0 同时答对两题，同时答错十五题。RC26 独对一题，Mem0 独对零题，精确双侧 p = 1。这个差值不能说明稳定领先，两个插件版本的得分完全相同。

| 题组 | RC26 | RC25 | Mem0 |
| --- | ---: | ---: | ---: |
| 更正后的当前事实 | 1/6 | 1/6 | 0/6 |
| 跨记录推理 | 0/6 | 0/6 | 0/6 |
| 事实归属及信息不足 | 2/6 | 2/6 | 2/6 |
| **合计** | **3/18** | **3/18** | **2/18** |

- 三组都在信息不足的第 17、18 题答“不知道”。其余 16 道有确定答案的题里，两个插件只答对了更正后的参赛号，Mem0 没有得分。
- 第 5、14、16 题的 RC26 回答包含正确的场地、修理对象和角色，但整句没有匹配预先锁定的简答格式。三题都保留零分。
- 第 7 题 RC26 只召回了分工，缺少网名对应的真名。第 11、12 题看到两条记录，仍未算出剩余数量和个人费用。
- Mem0 的 36 次写入均未报告 SDK 错误，全部题目有检索内容。三个系统的平均注入长度分别为 RC26 72.2 字符、RC25 77.7 字符、Mem0 252.7 字符。

## 测试设计

本轮专门测用户直接提问时，DSH 最后能不能给出简短的中文答案。保留[上一轮四选一](../desktop-core-v7/README.md)和[已知功能回归](../desktop-core-validation/RC23.md)的独立结果，三组数据不相加。

1. 由独立出题者编写 18 个新场景。出题者不了解插件实现，没有参考前几轮试题或结果。代码包由 `f1c4138` 构建。`e113bd9` 在评测前锁定[输入](cases.json)、[正则与标准简答](gold.json)和[规则](protocol.json)。两个参照组先运行。`8c1cdd6` 锁定[候选安装包哈希](candidate-lock.json)后才查看题面、答案和参照组输出。
2. 每题两次输入，第三次会话直接问问题。两版插件分别安装在独立的 DSH 0.2.2-rc.5 profile 里，每题新工作区。Mem0 OSS 3.3.1 使用独立用户，两次 `Memory.add`，均用 `infer:true`。取一次 `Memory.search` 的前两条完整记录。检索和模型均看不到参考答案。
3. 三组用同一个真实 DSH CLI、本地 Qwen2.5-1.5B-Instruct Q5_K_M 和同一条简答指令。两组插件可在适用时使用原生的确定性答复功能，Mem0 用检索适配器接入读者。原始答复、证据长度和注入内容可在 [RC26](candidate.json)、[RC25](baseline.json)、[Mem0](mem0-native.json) 中逐条查看。[SDK 写入与检索](extraction.json) · [统计汇总](summary.json)
4. 首答去掉两端空白后须完整匹配出题时固定的表达式，允许预先规定的同义词和标点。空答、写入失败和不符合要求的长句均记错。没有人工补分或重试。配对差异用双侧精确 McNemar 检验，分数只适用于这 18 道合成题、本地模型和当前配置。

## 离线复核

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v9'
$r = 'bench/desktop-core-v9'
$out = Join-Path $env:TEMP ('v9-' + [guid]::NewGuid().ToString('N') + '.json')
node bench/desktop-core-v1/compare.mjs "$r/mem0-native.json" "$r/baseline.json" "$r/candidate.json" $out
if ((Get-FileHash $out).Hash -ne (Get-FileHash "$r/summary.json").Hash) { throw 'Score mismatch' }
Remove-Item Env:DESK_CORE_SUITE
```

## 重新调用宿主

按[第七轮的环境说明](../desktop-core-v7/README.md)启动三个本地服务。使用完整 Git 历史、Node.js 24、npm 11.16.0、Python 3.12+ 和 `npm ci --prefix bench` 安装的 SDK。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。

```powershell
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v9'
$version = 26
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 25 $run
python bench/desktop-core-validation/repack.py $version $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.25.tgz'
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

Mem0 组校验传入的 RC25 包哈希，只加载 Mem0 适配器。不同执行环境下独立生成的回答可能不同。检查已公布的分数应使用上一节的离线方法。
