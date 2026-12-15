# 第六轮中文桌面记忆对照

**RC23 未达到目标。** 在真实 DeepSeek Harness 的 24 道四选一题中，RC23 比 Mem0 少答对一道，比 RC22 少答对六道。表中的数字均统计每道题的首次最终回答。

| 路径 | RC23 | RC22 | Mem0 OSS 3.3.1 | RC23 独对 / Mem0 独对 | 配对双侧 p |
| --- | ---: | ---: | ---: | ---: | ---: |
| [预先约定的主测](summary.json) | 4/24 | 10/24 | 5/24 | 3 / 4 | 1 |
| [保留 Mem0 两条完整记录](control-summary.json) | 4/24 | — | 9/24 | 2 / 7 | 0.180 |
| [Mem0 直接存中文原话](control-summary.json) | 4/24 | — | 7/24 | 2 / 5 | 0.453 |
| [去掉选项，按语义盲评](free-summary.json) | 2/24 | — | 3/24 | 0 / 1 | 1 |

这四行共用同一批问题。两项 Mem0 补测复用 RC23 主测首答。各行不能合并计分。p 值采用配对 McNemar 精确检验，未做多重比较校正。

## 首答为什么会退步

第 4 题先给设备取外号，再单独安排备份时间。RC22 给模型的两句话可以连起来读，笔记本叫木棉，周二备份木棉。RC23 只保留了时间表，模型选成了周四。第 19 题缺少签收人的分工表，第 22 题缺少杂志的出版信息。这三题都是 RC22 答对、RC23 答错。还有题目在收到相同引文后给出不同回答，不能把每次变化都归因于检索。

RC23 曾让证据选择模型同时标出一个相关分句。RC24 撤掉这一要求，恢复只选择来源，保留确定性规则和原话复核。RC22 对 RC23 独对 6 题，RC23 没有独对题，双侧 p 为 0.03125。[新一轮独立比较](../desktop-core-v7/README.md) · [固定回归及已知题回放](../desktop-core-validation/RC23.md)

## 计分边界

- 在提交 `602c2b6` 固定了独立编写的[题目](cases.json)、[答案](gold.json)和[主协议](protocol.json)。独立执行者在候选包开发期间先跑对照组。开发者在 `5a3ab5f` [锁定候选包](candidate-lock.json)后才查看新题和对照结果。六类题各四道，正确字母均匀分布。
- [RC22](baseline.json) 和 [RC23](candidate.json) 分别在独立的 DSH 0.2.2-rc.5 配置下安装，使用中文本地预设。每题一个新工作区，分两次输入、第三次提问，三个会话彼此独立。插件只以问题检索，选择题选项放在最终读者的系统提示中。
- [Mem0 原生抽取](extraction.json)使用独立用户标识、两次 `Memory.add`、`infer:true` 和一次 `Memory.search`。本地 BGE-small-zh-v1.5 做向量检索。Qwen2.5-1.5B-Instruct Q5_K_M 抽取用 16K 上下文，每次输出上限 2048。三方最终答题都用同一版本的真实 DSH、同一权重的本地 Qwen、8192 上下文、64 输出上限和同一题面。两个插件可以自行组织原话，Mem0 通过[适配器](../desktop-core-v1/adapter.mjs)注入原生结果。
- 仅接受首答去除首尾空白后与标准大写字母完全一致。空检索、写入失败或格式错误也计入分母。三组均无格式错误。Mem0 的 48 次抽取均成功，24 次检索均有结果。
- 原协议每条结果限 160 个 Unicode 码点。检查[Mem0 首次作答](mem0-native.json)后发现 11 题触及截断，11 题的引文不含汉字，两类可重叠。[追加检查](control-protocol.json)先保留[完整的两条原生记录](mem0-full.json)，其中 13 题证据不变，直接复用原答。再用 `infer:false` [保存原话](raw-extraction.json)，24 题均取回两条中文原文，按原生顺序送进 [DSH](mem0-raw.json)。这两项属于查看主测证据后的补测。
- [开放问答协议](free-protocol.json)在无选项作答前单独锁定。插件重新写入相同两条陈述，Mem0 沿用主测的检索内容，双方都实际重新调用 DSH。去掉选项后，模型经常回答“不知道”。[RC23](free-candidate.json) 仅答对第 6、18 题，[Mem0](free-mem0.json) 答对第 1、6、18 题。三名独立 AI 评分者仅看到题目、[事先写好的语义规则](free-rubric.json)和去重后按哈希排序的 33 条答复，无法看到组别、记忆或选项。[第一份](free-votes-1.json)、[第二份](free-votes-2.json)、[第三份](free-votes-3.json)评分一致。第 21 题要求明确指出两张单据无法确定房间，三者均未接受单独一句“不知道”。评分者可能存在共同偏差。

开放问答协议中“full native Mem0 extraction”的表述有歧义。实验复用了整批抽取结果，实际送入读者的是主测的 `context` 字段，11 题有单条 160 字符的截断。完整无截断的补测只做了选择题。开放问答中两组答对的题都属于信息不足的题，20 道信息充足的题两组均为 0/20。主测中 RC23 与 Mem0 平均分别注入约 72 和 222 个字符。不能据此推断其他模型的表现。

## 离线复核

在仓库根目录运行以下命令。原始首答和逐项投票已提交，无需模型或账号。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v6'
$r = 'bench/desktop-core-v6'
$out = Join-Path $env:TEMP ('dsh-v6-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $out | Out-Null
node bench/desktop-core-v1/compare.mjs "$r/mem0-native.json" "$r/baseline.json" "$r/candidate.json" "$out/summary.json"
node "$r/check-controls.mjs" $r "$out/control-summary.json"
node "$r/grade-free.mjs" blind $r "$out/blind-answers.json"
node "$r/grade-free.mjs" score $r "$out/free-summary.json"
Remove-Item Env:DESK_CORE_SUITE
```

生成主测记录可按[第七轮的说明](../desktop-core-v7/README.md)改为 `desktop-core-v6`，安装包用 22、23。补测使用同一输出目录、同一版主测记录和当时的插件包。

```powershell
$env:DESK_CORE_SUITE = 'desktop-core-v6'
$env:DESK_CORE_EXTRACTION = Join-Path $run 'extraction.json'
node "$driver/host.mjs" mem0-full $baseline $baseSha "$run/mem0-full.json" "$run/mem0-native.json"
node "$driver/host.mjs" free-mem0 $baseline $baseSha "$run/free-mem0.json"
node "$driver/host.mjs" free-candidate $archive $sha "$run/free-candidate.json"
node "$driver/extract.mjs" "$run/raw-extraction.json" --verbatim
$env:DESK_CORE_EXTRACTION = Join-Path $run 'raw-extraction.json'
node "$driver/host.mjs" mem0-raw $baseline $baseSha "$run/mem0-raw.json" "$run/mem0-native.json"
node bench/desktop-core-v6/grade-free.mjs blind $run "$run/blind-answers.json"
Remove-Item Env:DESK_CORE_EXTRACTION
Remove-Item Env:DESK_CORE_SUITE
```

新生成的无选项回答需按同一规则分别评分。评分文件绑定匿名答复文件的 SHA-256，不能把已有票数套到不同输出上。
