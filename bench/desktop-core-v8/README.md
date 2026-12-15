# 中文简答首答对照

**12 道未用于开发的新题中，真实 DSH 首次最终回答严格得分为 RC25 4/12，Mem0 OSS 3.3.1 2/12，RC24 5/12。** RC25 在这组题上超过 Mem0，比 RC24 少答对一题。RC25 和 Mem0 共同答对 2 题，共同未得分 8 题。RC25 独对 2 题，Mem0 独对 0 题，配对双侧精确 p = 0.5。这个差距不足以证明稳定领先。

| 场景 | RC25 | RC24 | Mem0 原生完整记录 |
| --- | ---: | ---: | ---: |
| 个人资料和偏好 | 1/3 | 2/3 | 0/3 |
| 更新和更正 | 0/3 | 0/3 | 0/3 |
| 人员分工和物品 | 2/3 | 1/3 | 1/3 |
| 条件与信息不足 | 1/3 | 2/3 | 1/3 |
| **全部** | **4/12** | **5/12** | **2/12** |

## 逐题看首答

下表原样保留首次最终回答，题意一栏为简写。完整两轮陈述和追问见[题目](cases.json)。

| 题意 | 参考简答 | RC25 | RC24 | Mem0 |
| --- | --- | --- | --- | --- |
| 自己住哪个小区 | 云栖苑 | 云栖苑小区 | 云栖苑小区 | 不知道。 |
| 豆花最喜欢加什么 | 桂花冻 | 不知道。 | 我吃豆花最喜欢加桂花冻。 | 不知道。 |
| 写随笔的笔名 | 小满舟 | 我从初中起就用笔名小满舟写随笔。 | 小满舟 | 不知道。 |
| 现在的储物柜号码 | 283号 | 不知道。 | 不知道。 | 不知道。 |
| 第一次独自旅行去了哪座城市 | 扬州 | 不知道。 | 苏州 | 不知道。 |
| 小猫的新名字 | 麦芽 | 不知道。 | 不知道。 | 不知道。 |
| 现在谁借投影仪 | 沈蕾 | 不知道 | 不知道 | 杜鹏负责借投影仪。 |
| 第一次读书会谁带签到本 | 宋洁 | 宋洁 | 宋洁 | 不知道 |
| 义卖时郑卓保管什么 | 遮阳伞 | 遮阳伞 | 不知道。 | 遮阳伞 |
| 合唱团今天去哪排练 | 听松厅 | 不知道。 | 桂花亭 | 不知道 |
| 寄给徐老师的样书用什么包装 | 牛皮纸袋 | 我不知道。 | 牛皮纸袋 | 不知道。 |
| 没说过的转椅颜色 | 不知道 | 不知道。 | 不知道。 | 不知道。 |

- RC25 相比 Mem0 多答对住址和第一次读书会的分工。读书会的两条记录中，同一批人第二次交换了任务，回答需对应第一次。
- 预定规则要求只给简答。RC25 第 3 题、RC24 第 2 题虽然说出了正确内容，但整句复述没有匹配预先锁定的格式，均未得分。
- 更正场景是明显短板。第 5、6 题 RC25 已经取回更正后的城市和猫名，读者都答“不知道”。第 4 题结构化字段把“游泳馆给我”当成了字段名，生成的提示也不自然。
- RC24 与 RC25 的 12 题里有 10 题注入文本相同，其中有 5 题最终文字不同。两版之间的分差不能简单归因于合计金额保护规则。Mem0 有 24 次原生抽取、23 条检索结果，未发生 SDK 写入错误。两版插件和 Mem0 都没有空检索或空答。RC25、RC24、Mem0 平均分别注入约 71、71、155 个字符。

## 测试设计

本轮专门测用户直接提问时，DSH 最后能不能给出简短的中文答案。保留[上一轮四选一](../desktop-core-v7/README.md)和[已知功能回归](../desktop-core-validation/RC23.md)的独立结果，三组数据不相加。

1. 由独立出题者编写 12 个新场景。出题者不了解插件实现，没有参考前几轮试题或结果。代码包由 `21a708f` 构建。`443ca0e` 在评测前锁定[输入](cases.json)、[正则与标准简答](gold.json)、[规则](protocol.json)和[安装包哈希](candidate-lock.json)。
2. 每题两次输入，第三次会话直接问问题。两版插件分别安装在独立的 DSH 0.2.2-rc.5 profile 里，每题新工作区。Mem0 OSS 3.3.1 使用独立用户，两次 `Memory.add`，均用 `infer:true`。取一次 `Memory.search` 的前两条完整记录。检索和模型均看不到参考答案。
3. 三组用同一个真实 DSH CLI、本地 Qwen2.5-1.5B-Instruct Q5_K_M 和同一条简答指令。两组插件可在适用时使用原生的确定性答复功能，Mem0 用检索适配器接入读者。原始答复、证据长度和注入内容可在 [RC25](candidate.json)、[RC24](baseline.json)、[Mem0](mem0-native.json) 中逐条查看。[SDK 写入与检索](extraction.json) · [统计汇总](summary.json)
4. 首答去掉两端空白后须完整匹配出题时固定的表达式，允许预先规定的同义词和标点。空答、写入失败和不符合要求的长句均记错。没有人工补分或重试。配对差异用双侧精确 McNemar 检验，分数只适用于这 12 道合成题、本地模型和当前配置。

## 离线复核

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v8'
$r = 'bench/desktop-core-v8'
$out = Join-Path $env:TEMP ('v8-' + [guid]::NewGuid().ToString('N') + '.json')
node bench/desktop-core-v1/compare.mjs "$r/mem0-native.json" "$r/baseline.json" "$r/candidate.json" $out
if ((Get-FileHash $out).Hash -ne (Get-FileHash "$r/summary.json").Hash) { throw 'Score mismatch' }
Remove-Item Env:DESK_CORE_SUITE
```

## 重新调用宿主

按[第七轮的环境说明](../desktop-core-v7/README.md)启动三个本地服务。使用完整 Git 历史、Node.js 24、npm 11.16.0、Python 3.12+ 和 `npm ci --prefix bench` 安装的 SDK。将 `$cli5` 指向 DSH 0.2.2-rc.5 的 `lib/bin.js`。

```powershell
$env:DSH_CLI_JS = $cli5
$env:DESK_CORE_SUITE = 'desktop-core-v8'
$version = 25
$driver = 'bench/desktop-core-v1'
$run = Join-Path $env:TEMP ('dsh-run-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 24 $run
python bench/desktop-core-validation/repack.py $version $run
$baseline = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.24.tgz'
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

Mem0 组校验传入的 RC24 包哈希，只加载 Mem0 适配器。不同执行环境下独立生成的回答可能不同。检查已公布的分数应使用上一节的离线方法。
