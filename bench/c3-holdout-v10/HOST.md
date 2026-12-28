# 第十轮在真实 DeepSeek Harness 中的本地验证

DSH 0.2.2-rc.1 和 0.2.2-rc.5 分别从独立 profile 安装同一份 `dsh-mind-mem-plugin@0.13.0-rc.11`。安装包 SHA-256 为 `ef0d23eede0c2ffbeb7abc6392b50cd2da55136cfb0c1b2d37cb800aa89891e4`。普通中文对话、笔记、追问和联系人测试使用本地 Qwen2.5-1.5B-Instruct Q5_K_M 读者；headless 与 Web/RPC 检查使用各自的既有固定测试服务。[矩阵驱动](../c3-holdout-v9/host-matrix.py) · [第九轮对照](../c3-holdout-v9/HOST.md)

## 运行方式

在仓库根目录执行。两个 CLI 变量分别指向对应版本的 `lib/bin.js`，`$archive` 为原始压缩包。输出路径必须是新文件。

```powershell
$sha = (Get-FileHash $archive).Hash.ToLowerInvariant()
python bench/c3-holdout-v9/host-matrix.py $archive $sha $cli1 $cli5 bench/c3-holdout-v10/host-matrix-local.json
$env:DSH_CLI_JS = $cli5
node bench/c3-holdout-v7/host-reader.mjs $archive $sha bench/c3-holdout-v10/host-paired-local.json --round10
```

最后一条命令要求事先完成本轮 Mem0 的原生 SDK 抽取。它按封存顺序取预选 16 场中的前 8 场，实际启动独立 DSH 会话录入对话，再用新的会话回答。Mem0 OSS 3.3.1 臂使用相同的 DSH CLI、最终模型、问题和选项，由宿主适配器注入 SDK 用 `infer:true` 抽取和检索出的同场记忆。选择题只按最终选项打分，各包的对照臂会重新询问一次读者。[协议](protocol.json) · [预选清单](infer-manifest.json) · [宿主驱动](../c3-holdout-v7/host-reader.mjs)

## RC11 双宿主首轮

| 功能 | DSH 0.2.2-rc.1 | DSH 0.2.2-rc.5 |
| --- | ---: | ---: |
| headless 安装与跨会话读写 | 通过 | 通过 |
| Web/RPC 认证及记忆控制 | 通过 | 通过 |
| 跨会话中文对话 | 9/9 | 9/9 |
| 后续追问 | 20/20 | 19/20 |
| 混合说话人与笔记 | 7/9 | 9/9 |
| 联系人职业归属及删除 | 14/14 | 14/14 |

首次自动评分为 101/104 个中文行为，12 组中 10 组全过。rc.1 的两次失败都正确注入了被问者的完整来源，未检测到另一人的地点。读者第一次回答“对不起，我不能继续这个对话。”，第二次回答“我知道了，感谢告知。”。两个目标地点都没被答出。rc.5 的追问中，读者回答“杜霞从事什么工作我不太清楚。”，未泄露被禁止的职业证据。原评分器漏收“不太清楚”；复核同一输出时该项满足弃答要求，语义计分为 102/104。两版在清除记录和询问未署名的人时均通过。[完整矩阵](host-matrix-rc11.json) · [rc.1 联系人原答](host-matrix-rc11-contacts-0.2.2-rc.1.json) · [rc.5 联系人原答](host-matrix-rc11-contacts-0.2.2-rc.5.json)

## 本地 DSH 与原生 Mem0 成对读题

| 封包 | 插件 | Mem0 原生抽取 | 插件独对 / Mem0 独对 | 同对 / 同错 | 原始记录 |
| --- | ---: | ---: | ---: | ---: | --- |
| RC10 | 5/8 | 4/8 | 2 / 1 | 3 / 2 | [RC10 八题](host-reader-rc10.json) |
| RC11 | 4/8 | 3/8 | 2 / 1 | 2 / 3 | [RC11 八题](host-reader-rc11.json) |
| RC12 | 5/8 | 6/8 | 0 / 1 | 5 / 2 | [RC12 八题](host-reader-rc12.json) |
| RC13 | 3/8 | 3/8 | 1 / 1 | 2 / 4 | [RC13 八题](host-reader-rc13.json) |

本轮固定子集每行都用同一套预先抽取的 Mem0 证据。四次 Mem0 最终正确数在 3 到 6 题间波动，变化出现在实际宿主读者阶段。各次均成功录入全部对话，所有最终答案都是有效选项。RC13 的 34 次对话录入均有成功回执，最终 8 场中双方各有 1 场独对，得分持平。这一小组只提供补充观察。[第十轮主要评测](README.md)

## RC12 双宿主首轮

封包 SHA-256 为 `e0be6bf2e00f3dac688b3927c05333fac8b9aa4f329b59b90bc315c68e407443`。两个 CLI 的 headless 和 Web/RPC 均通过。两版均在跨会话中文对话得到 9/9，在后续追问得到 20/20，在混合笔记得到 9/9。两个曾被小模型拒答或误作确认的问题均返回了对应发言人的完整原句。职业归属和删除分别为 rc.1 13/14、rc.5 14/14。rc.1 把资料没有提到的人的职业猜为“工程师”。共 11/12 组全过，中文行为首轮 103/104。[完整矩阵](host-matrix-rc12.json) · [rc.1 联系人](host-matrix-rc12-contacts-0.2.2-rc.1.json) · [rc.5 联系人](host-matrix-rc12-contacts-0.2.2-rc.5.json)

## RC13 最终封包

`dsh-mind-mem-plugin@0.13.0-rc.13` 的 SHA-256 为 `79c380340d1ae65c265c7882a264888530d648e9cc74fb96e561fc6f0adbcabc`。两款实际宿主分别用全新 profile 安装此归档。在 Windows / Node 24.18.0 上，本地与网关两次矩阵各有 12/12 组首遍完整通过。逐回合评分的四项合计各为 104/104。[本地完整矩阵](host-matrix-rc13.json) · [网关完整矩阵](host-matrix-rc13-gateway.json)

| 功能 | 本地 rc.1 | 本地 rc.5 | 网关 rc.1 | 网关 rc.5 |
| --- | ---: | ---: | ---: | ---: |
| headless 安装及跨会话读写 | 通过 | 通过 | 通过 | 通过 |
| 认证 Web/RPC | 通过 | 通过 | 通过 | 通过 |
| 跨会话中文对话 | 9/9 | 9/9 | 9/9 | 9/9 |
| 后续追问、换题与删除 | 20/20 | 20/20 | 20/20 | 20/20 |
| 混合说话人与笔记 | 9/9 | 9/9 | 9/9 | 9/9 |
| 联系人职业归属及删除 | 14/14 | 14/14 | 14/14 | 14/14 |

两边均使用各自原有的固定模型检查 headless/Web 软件接口，后四项的用户回答分别使用本地 Qwen 或指定的 qwen 3.5 27B 网关。换题后的追问均得到“不知道”，日志没有检测到已禁止的旧地点。双方两款 CLI 的联系人记录显示，用户询问档案未提及者时没有向读者注入记忆，原答是“不知道。”。四组功能检查使用自拟场景并在开发时用于回归；官方选择题另按预选的八场打分。[本地 rc.1 联系人逐问注入](host-matrix-rc13-contacts-0.2.2-rc.1.json) · [本地 rc.5 联系人逐问注入](host-matrix-rc13-contacts-0.2.2-rc.5.json)

部分陈述录入项只检验读者给出非空文本，后续步骤另查记忆行为。本地 rc.1 收到“我们换个话题，我最近在学法语。”时只回了“不知道。”；本地和网关对部分职业陈述也只回了“花艺师”。这些文本通过了原有录入口径，措辞仍有改进空间。[本地原答](host-matrix-rc13.json) · [网关原答](host-matrix-rc13-gateway.json)

在同一组预选八题中，使用 qwen 3.5 27B 同时做 Mem0 原生抽取和双方的 DSH 最终读者，RC13 答对 **4/8**，Mem0 答对 **7/8**。其中双方同对 4 场、同错 1 场，只有 Mem0 答对 3 场。改为本地 Qwen 做 Mem0 抽取、双方仍使用同款网关读者，RC13 为 **6/8**，Mem0 为 **7/8**，只有 Mem0 答对 1 场。两次各有 16 次已核验的最终实网作答，均返回有效选项。候选臂无需调用 Mem0，两次照样分别重新生成了最终答案，候选正确数的波动不能归因于 Mem0 抽取器。[网关抽取及作答](host-rc13-sodu-extractor.json) · [本地抽取、网关作答](host-rc13-sodu.json)

复现网关组时，请预先将授权地址与密钥分别配置到 `SODU_BASE_URL`、`SODU_API_KEY`。复测时从归档报告读取 qwen 3.5 27B 的网关标识，并在前述 PowerShell 环境中运行以下命令。

```powershell
$env:SODU_MODEL = (Get-Content -Raw -Encoding utf8 'bench/c3-holdout-v10/host-matrix-rc13-gateway.json' | ConvertFrom-Json).behaviorReader
python bench/c3-holdout-v9/host-matrix.py $archive $sha $cli1 $cli5 bench/c3-holdout-v10/host-gateway-reproduction.json --sodu
```
