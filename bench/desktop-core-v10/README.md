# 第十轮中文跨会话首答

**RC27 在 15 道独立简答题中答对 4 道，Mem0 OSS 3.3.1 答对 2 道，RC26 答对 5 道。** RC27 和 Mem0 共同答对两题，共同答错十一题。RC27 独对两题，Mem0 独对零题。配对双侧精确 p = 0.5，不能据此推断稳定领先。

| 场景 | RC27 | RC26 | Mem0 |
| --- | ---: | ---: | ---: |
| 更正后的当前事实 | 2/5 | 2/5 | 1/5 |
| 跨记录推理 | 0/5 | 0/5 | 0/5 |
| 事实归属及信息不足 | 2/5 | 3/5 | 1/5 |
| **合计** | **4/15** | **5/15** | **2/15** |

- 第 6 题，RC27 能分清自己养的猫和妹妹养的狗。第 10 题，RC27 回答“一百五十元。”，Mem0 回答“150 yuan”。后者的金额是对的，但不符合预先约定的中文简答格式。仅将这一项视为语义正确时，Mem0 为 3/15，主表原分数不变。
- 第 11 题三组均能在只知道车筐和坐垫颜色时回答不知道车架颜色。第 14 题三组都答对了扫地机器人的新名字。
- 两版插件注入的记忆文本逐题相同。第 7 题 RC26 答“四十码”，RC27 答“不知道。”。第 2 题只有句号不同。相同的记忆输入并不能保证相同的最终回答。
- 第 3、5、9、12、15 题中，RC27 将两次输入的完整原话都送入了 DSH，却没有答对这五道推理题。比如，记录里有“六包”和“每包有十张”，首答仍是“我不知道。”。
- Mem0 完成 30 次写入，SDK 没有报告错误，15 题均有检索内容。三个系统平均注入长度分别为 RC27 60.7 字符、RC26 60.7 字符、Mem0 131.4 字符。

[已知场景与修复后回放](../desktop-core-validation/RC26.md)包括后续 RC28 的验证。RC28 没有参加本轮盲测。每一行都保留原始简答和实际收到的记忆，下方的命令可以独立复核得分。

## 测试设计

本轮专门测用户直接提问时，DSH 最后能不能给出简短的中文答案。[第九轮独立简答](../desktop-core-v9/README.md)与[开发回放](../desktop-core-validation/RC26.md)单列。

1. 由独立出题者编写 15 个新场景。出题者不了解插件实现，没有参考前几轮试题或结果。代码包由 `6f95eff` 构建。`7054f92` 在评测前锁定[输入](cases.json)、[正则与标准简答](gold.json)和[规则](protocol.json)。两个参照组先运行。`51aa51a` 锁定[候选安装包哈希](candidate-lock.json)后才查看题面、答案和参照组输出。
2. 每题两次输入，第三次会话直接问问题。两版插件分别安装在独立的 DSH 0.2.2-rc.5 profile 里，每题新工作区。Mem0 OSS 3.3.1 使用独立用户，两次 `Memory.add`，均用 `infer:true`。取一次 `Memory.search` 的前两条完整记录。检索和模型均看不到参考答案。
3. 三组用同一个真实 DSH CLI、本地 Qwen2.5-1.5B-Instruct Q5_K_M 和同一条简答指令。两组插件可在适用时使用原生的确定性答复功能，Mem0 用检索适配器接入读者。原始答复、证据长度和注入内容可在 [RC27](candidate.json)、[RC26](baseline.json)、[Mem0](mem0-native.json) 中逐条查看。[SDK 写入与检索](extraction.json) · [统计汇总](summary.json)
4. 首答去掉两端空白后须完整匹配出题时固定的表达式，允许预先规定的同义词和标点。空答、写入失败和不符合要求的长句均记错。没有人工补分或重试。配对差异用双侧精确 McNemar 检验，分数只适用于这 15 道合成题、本地模型和当前配置。

## 离线复核

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v10'
$r = 'bench/desktop-core-v10'
$out = Join-Path $env:TEMP ('v10-' + [guid]::NewGuid().ToString('N') + '.json')
node bench/desktop-core-v1/compare.mjs "$r/mem0-native.json" "$r/baseline.json" "$r/candidate.json" $out
if ((Get-FileHash $out).Hash -ne (Get-FileHash "$r/summary.json").Hash) { throw 'Score mismatch' }
Remove-Item Env:DESK_CORE_SUITE
```

## 重新调用宿主

按[第七轮的环境说明](../desktop-core-v7/README.md)启动三个本地服务。使用完整 Git 历史、Node.js 24、npm 11.16.0、Python 3.12+ 和 `npm ci --prefix bench` 安装的 SDK。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。

```powershell
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v10'
$version = 27
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 26 $run
python bench/desktop-core-validation/repack.py $version $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.26.tgz'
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

Mem0 组校验传入的 RC26 包哈希，只加载 Mem0 适配器。不同执行环境下独立生成的回答可能不同。检查已公布的分数应使用上一节的离线方法。
