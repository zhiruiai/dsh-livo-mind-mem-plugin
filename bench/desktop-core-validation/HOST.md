# 本地 DSH 宿主验证

同一个 RC14 归档用于全部候选测试，SHA-256 为 `e468b28700f3d0628b67cf16ae9d5aff3c9b5ec45a4d8866f3d214a1952cc02f`。本机使用 Windows、Node 24.18.0 和本地中文 Qwen 读者。中文原话检索配置沿用封包中的 `chinese-local.patch.yml`。

### 对话归属和更正

在真实 DSH `0.2.2-rc.5` 中分别安装 RC13 和 RC14。每次自然语言录入和每次 `/mindmem get 座位` 都启动新的 headless 进程。同一版本使用自己的临时 profile 与工作区。[脱敏后的首轮查询值](owner-correction.json)

| 操作后读取“座位” | 预期 | RC13 | RC14 |
|---|---|---|---|
| “我的座位是东排。她的座位不是南排，而是北排。” | 东排 | 北排 | 东排 |
| “我的座位不是东排，而是北排。” | 北排 | 北排 | 北排 |

这四次录入进程均正常退出。自由生成的确认语只留字符数和 SHA-256，原生管理命令读到的值逐字保留。更早的两个独立试跑启用了默认全套工具，RC13 首次录入在 180 秒超时，RC14 首次录入进程返回 1，均未进行字段查询。表格使用与中文宿主矩阵一致的精简工具配置。此用例专门检验已知错误，未计入盲测。

### 已知八题及宿主矩阵

八题取自第十轮既有场景，训练或修复时已经见过，不能提供独立泛化证据。候选重新通过 DSH 写入原始对话并跨会话作答。Mem0 3.3.1 使用第十轮封存的原生自动抽取与检索结果，双方本次均在真实宿主中重新作答。两臂共用本地读者、提问及选项，插件走正常证据注入路径，Mem0 走宿主适配器。两个来源的实际注入长度可不同。[原始协议及宿主驱动说明](../c3-holdout-v10/HOST.md)

写入审计通过 DSH 人类消息的事件 ID 和准确原话查 SQLite。引文覆盖采用事先为这八道已知题列出的充分原话轮次，逐字检查实际发送给读者的插件原话，并与原宿主报告逐题核对上下文哈希。正确的转述可能无法按逐字口径计入。[判定代码](audit-originals.py) · [RC13 原话审计](rc13-evidence.json)

| 真实 DSH 本地 Qwen 的首轮结果 | RC13 | RC14 |
|---|---:|---:|
| 输入的 34 句中按原消息 ID 保存的句数 | 32 | 32 |
| 实际注入上下文含充分原话的场景 | 4/8 | 5/8 |
| 插件最终答对 | 3/8 | 3/8 |
| 当次 Mem0 最终答对 | 3/8 | 4/8 |

RC14 这次双方同对 3 场，皆错 4 场，只有 Mem0 答对 1 场。16 次最终输出均为有效选项，候选的 34 次原话录入均有成功回执。与 RC13 对比，只有一道长对话改变了实际注入的上下文，截取片段包含了题目所需原话，最终选择仍然错误。Mem0 两次逐题检索上下文的哈希完全相同，最终得分由 3 到 4。这个小样本能定位错误阶段，未测出候选最终答题的提升。[RC13 逐题初答](../c3-holdout-v10/host-reader-rc13.json) · [RC14 逐题初答](rc14-known-eight.json) · [RC14 原话审计](rc14-evidence.json)

相同 RC14 包分别安装在 DSH `0.2.2-rc.1`、`0.2.2-rc.5`，首轮本地集成矩阵 12/12 组通过。两款 CLI 的 headless、认证 Web/RPC 使用既有测试服务；中文多会话、追问、混合笔记和联系人用本地 Qwen，两个版本各通过 9/9、20/20、9/9 和 14/14，合计 104/104 步。这里面包括陈述写入、删除和实际提问。[完整宿主矩阵](rc14-matrix.json) · [rc.1 联系人原答](rc14-matrix-contacts-0.2.2-rc.1.json) · [rc.5 联系人原答](rc14-matrix-contacts-0.2.2-rc.5.json)

Windows PowerShell 复现时，令 `$archive`、`$sha` 表示上述归档和摘要，`$cli1`、`$cli5` 为两款 DSH CLI 的 `lib/bin.js`。开启现有本地模型服务并重建第十轮评测输入和原生 Mem0 抽取，用新的输出文件名执行下列命令。

```powershell
python bench/c3-holdout-v9/host-matrix.py $archive $sha $cli1 $cli5 matrix-rerun.json
$env:DSH_CLI_JS = $cli5
node bench/c3-holdout-v7/host-reader.mjs $archive $sha eight-rerun.json --round10
python bench/desktop-core-validation/audit-originals.py eight-rerun.json evidence-rerun.json
python bench/desktop-core-validation/owner-correction.py $archive $cli5 owner-private.json
```
