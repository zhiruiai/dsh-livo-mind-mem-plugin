<div align="center">

# MindMem · DeepSeek Harness 长期记忆

**记得上次说过的事，也分得清是谁说的。**

[![DSH 宿主验证](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml/badge.svg?branch=main)](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml)
[![MIT](https://img.shields.io/badge/license-MIT-107969)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Node.js_24-3267ab)](src/harness/plugin.ts)
[![SQLite](https://img.shields.io/badge/SQLite-local-475b83)](OPERATIONS.md)

[公开测评](#公开测评)　·　[快速上手](#快速上手)　·　[工作原理](#工作原理)　·　[配置与隐私](#配置与隐私)　·　[复现成绩](#复现成绩)

</div>

`dsh-mind-mem-plugin` 为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 保存个人事实、经历和约定。数据放在本机 SQLite，默认无需另起向量数据库。项目独立实现了 [Livo 团队 MindMem 论文](https://arxiv.org/abs/2611.16223) 中按当前问题选择状态、再回查原话的思路。[论文作者仓库](https://github.com/jiazhicheng7-ctrl/MindMem)

> **第一次聊天**　我寄存行李的时候，手机上显示的是 14:08。<br>
> **另一次聊天**　我取回行李时看了下时间，已经是 16:53 了。<br>
> **再开新会话**　行李从寄存到取回一共用了多少分钟？　→　**165 分钟**

[查看原话、算式与清空后的回答](bench/desktop-core-validation/rc44-elapsed.json)　·　[用三条命令复现](#试试跨会话计算)　·　[导入带署名的对话](#导入一段有署名的对话)

建议先在个人桌面的独立 profile 试用。涉及金额、授权或实际操作时，请核对原始记录。[部署与恢复](OPERATIONS.md)

## 公开测评

> 下方分数按测试时的版本保留。当前 RC45 候选包的安装、恢复与隔离检查见[部署验收](OPERATIONS.md#安装包验收)。本地脚本通过不代表目标环境已上线。

[PerLTQA](https://aclanthology.org/2024.sighan-1.18/) 覆盖 32 人的 8,593 道中文题，本次全部计分。显式导入对话后，RC44 第一条检索结果命中参考来源 **5,291 次（61.57%）**，允许看前两条时命中 **6,188 次（72.01%）**。这里衡量能否找到原始记录，回答质量见[下方首答实测](#真实问答表现)。

[两种写入方式都用 RC44 重新测过](bench/perltqa-rc43/README.md)，中文检索排名与 RC37 逐题一致。图中英文检索沿用 RC37 实测。

![MindMem RC37 与 Mem0 OSS 检索对比，中文采用显式导入，英文按原话写入](docs/benchmarks-rc37.svg)

### 中文记忆的变化来自哪里？

普通聊天会筛选值得保留的事实。显式导入则按说话人保留整段记录。以这 671 段非空对话为例，RC36 显式导入了 408 段，支持中文时间标题后能导入 546 段。检索时只输入问题正文，来源未入库的题仍计分。

| 中文记忆检索 | 题量 | RC44 自动写入 | RC44 显式导入 | Mem0 OSS |
| --- | ---: | ---: | ---: | ---: |
| 全部 · 首条命中 | 8,593 | 4,436 · 51.62% | 5,291 · 61.57% | 4,330 · 50.39% |
| 全部 · 前两条命中 | 8,593 | 4,770 · 55.51% | 6,188 · 72.01% | 6,068 · 70.62% |
| 个人资料 · 首条命中 | 357 | 322 · 90.20% | 321 · 89.92% | 305 · 85.43% |
| 人物关系 · 首条命中 | 897 | 634 · 70.68% | 629 · 70.12% | 635 · 70.79% |
| 事件 · 首条命中 | 4,501 | 3,480 · 77.32% | 3,376 · 75.01% | 2,392 · 53.14% |
| 多人对话 · 首条命中 | 2,838 | 0 · 0.00% | 965 · 34.00% | 998 · 35.17% |

**与 Mem0 比。** 显式导入组首条命中率高 **11.18 个百分点**，按人物配对重采样的 95% 区间为 [+7.52, +14.01]。前两条高 **1.40 个百分点**，区间为 [−2.73, +4.68]，仍不能确认稳定领先。单看多人对话和人物关系，Mem0 的首条命中率更高。RC44 测试时，自动写入未收录整段多人记录，前两条命中率为 55.51%，低于 Mem0 的 70.62%。

**与 RC36 比。** 同样采用显式导入，首条命中率从 57.70% 升到 61.57%，前两条从 66.55% 升到 72.01%。事件题首条净增 312 题，人物关系净减 10 题。对话题前两条净增 360 题。

每题最多两条来源，双方采用同一个中文 BGE。Mem0 OSS 3.3.1 使用原文模式（`infer: false`），沿用经校验的全量排名。开发中查看过这些公开数据，分数反映已知题上的表现，无法换算成全球排名。[复测、置信区间与限制](bench/perltqa-rc37/README.md) · [RC36 基线](bench/perltqa-rc36/README.md)

<details>
<summary><strong>展开英文分数与评分规则</strong></summary>

| 题集与指标 | MindMem RC37 | Mem0 OSS 3.3.1 |
| --- | ---: | ---: |
| LongMemEval-S · 首条命中标注用户发言 | 258/419 · 61.58% | 251/419 · 59.90% |
| LongMemEval-S · 两条内找全相关会话 | 303/470 · 64.47% | 281/470 · 59.79% |
| LongMemEval-S · 两条内命中任一相关会话 | 425/470 · 90.43% | 440/470 · 93.62% |
| LoCoMo · 命中任一标注原话 | 689/1,527 · 45.12% | 644/1,527 · 42.17% |
| LoCoMo · 找全标注原话 | 541/1,527 · 35.43% | 515/1,527 · 33.73% |

- [LongMemEval-S](https://github.com/xiaowu0162/LongMemEval) 的 500 题中，30 题考查拒答。检索比较覆盖其余 470 题，其中 419 题有标注的用户发言。MindMem 多找全 22 题涉及的会话，少命中 15 题的任一相关会话。
- [LoCoMo](https://aclanthology.org/2024.acl-long.747/) 使用 10 段长对话。每位说话人最多给一条引用。在能核对证据的非对抗题中，MindMem 多命中 45 题。[数据版本、上游评分器和配对区间](bench/international-rc35/README.md)

</details>

### 真实问答表现

**公开问答**　从 LoCoMo 每段对话固定抽取 10 题，共 100 题。双方都由同一个本地 Qwen2.5-1.5B 阅读检索出的原话。使用[作者的评分函数](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/task_eval/evaluation.py)，MindMem 的 **F1 为 22.57**，Mem0 为 **20.67**，满分 100。F1 衡量答案的词项重合度。差值的 95% 区间为 −4.09 至 +7.65 分，尚不能确认有稳定优势。问答生成使用 RC35，RC36 和 RC37 复测的每一条英文检索结果均与 RC35 相同。

**真实 DSH 首答**　每道题分两次写入，再开一个新会话提问。三组都使用 DSH `0.2.2-rc.5`、本地 Qwen2.5-1.5B 和相同的简答指令。插件可以在核实原文后直接回答，Mem0 OSS 3.3.1 采用自动抽取。按预先冻结的规则只计第一次最终回答。

| 项目自建中文新题 | 候选版本 | 上一对照版本 | Mem0 OSS |
| --- | ---: | ---: | ---: |
| [第十七轮 · 关系、比较与计算](bench/desktop-core-v17/README.md) | RC38 · 4/12 | RC37 · 4/12 | 0/12 |
| [第十八轮 · 计时、数量与费用](bench/desktop-core-v18/README.md) | RC41 · **0/12** | RC40 · 0/12 | 0/12 |

**第十八轮的难点在于找齐记录后仍会算错。** RC41 有 9 题找齐了两条原话，最终得分仍为 0/12。开发时已查看这些题目，下面的回放只能验证修复，无法证明真实 DSH 首答稳定超过 Mem0。

| 同题开发回放 | 答对 | 书签题的最终回答 |
| --- | ---: | --- |
| [RC43](bench/desktop-core-validation/rc43-v18-development.json) | 2/12 | 把剩下的 14 枚当成卖出的数量 |
| [RC44](bench/desktop-core-validation/rc44-v18-development.json) | **3/12** | 核对没有赠送或丢失后，算出 **3 × 20 − 14 = 46 枚** |

两版都答对了烧烤轮数和行李寄存时长。RC44 仍有 9 题失分，包括把墙绘的完工时刻 16:55 当作耗时。[逐项变化与错题](bench/desktop-core-validation/RC41.md)

**实际使用中，哪些回答值得信赖？** 下面是独立功能检查，覆盖提问前后的记录变化。

| 记忆里的条件 | DSH 中的表现 |
| --- | --- |
| 同一盏灯，19:15 开、21:40 关 | [答 145 分钟，清空后再问答“不知道”](bench/desktop-core-validation/rc44-elapsed.json) |
| 37 张海报，每个纸箱最多装 8 张 | [答至少 5 个纸箱](bench/desktop-core-validation/rc44-capacity.json) |
| 客厅空调启动、卧室空调关机 | [RC44 分清两台设备，回答不知道](bench/desktop-core-validation/rc44-scope.json) |
| 昨天开关空调，问今天的时长 | [RC44 没有引用昨天的时刻](bench/desktop-core-validation/rc44-scope.json) |

RC44 在 DSH `0.2.2-rc.1` 和 `0.2.2-rc.5` 上通过 [**12/12 组、104/104 个预设对话步骤**](bench/desktop-core-validation/rc44-matrix.json)。这些检查验证安装和指定行为，无法换算成开放问答准确率。

## 快速上手

在已配置模型的 DSH 环境中使用 Node.js 24。以下命令适用于 PowerShell，安装 GitHub 主分支的 headless 插件。

```powershell
git clone https://github.com/zhiruiai/dsh-livo-mind-mem-plugin.git
Set-Location dsh-livo-mind-mem-plugin
npm ci
npm run build
dsh plugin --profile headless add "link:$((Get-Location).Path)"
dsh headless --dump-config | Select-String dsh-mind-mem-plugin
```

在同一工作区连续运行三次。第一次写入，第二次更正，第三次在新的进程中查询。预期读到的是 **东厢**。

```powershell
dsh headless "记忆设置 排练室=西厢"
dsh headless "记忆设置 排练室=东厢"
dsh headless "记忆查询 排练室"
```

要直接查看存储值，可使用 DSH 原生命令 `/mindmem get 排练室`。`/mindmem set 排练室 = 东厢` 和 `/mindmem forget 排练室` 可直接写入和删除。这些命令无需调用模型。在 headless 中，为这次调用载入[管理路由](headless-admin.patch.yml)。

```powershell
dsh headless --patch ./headless-admin.patch.yml "/mindmem get 排练室"
```

<details>
<summary><strong>从作者索引安装，或打包到另一台机器</strong></summary>

在 DSH 的「插件」中开启「自定义插件索引」，在「发现」页添加下面的地址，搜索 `MindMem`。安装前核对卡片上的版本与提交。索引中的版本可能早于主分支。要使用本文的数量推算和时间换算，请核对版本为 RC44 或更高，或采用上面的源码安装。

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

[社区目录](https://deepseekplugin.org/plugins/submitted?slug=zhiruiai-2f-dsh-2d-livo-2d-mind-2d-mem-2d-plugin) · [DSH 索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

若要离线分发插件，在已安装开发依赖的源码目录打包。以下示例演示在当前目录打包并安装。如复制到另一台机器，安装命令中的路径请换成复制后的文件名。

```powershell
$packageFile = npm pack --silent
dsh plugin --profile headless add "file:./$packageFile"
```

Web 使用 `--profile web`。链接安装后修改 TypeScript 需要重新编译并重启 DSH。插件使用 ES modules、Cordis 和 `node:sqlite`，运行包没有额外 npm 运行依赖。

</details>

### 试试跨会话计算

按[配置与隐私](#配置与隐私)启动本机中文向量服务。在同一个新测试工作区运行三次，每条命令都会启动独立会话。

```powershell
dsh headless --patch ./chinese-local.patch.yml "我寄存行李的时候，手机上显示的是14:08。"
dsh headless --patch ./chinese-local.patch.yml "我取回行李时看了下时间，已经是16:53了。"
dsh headless --patch ./chinese-local.patch.yml "行李从寄存到取回一共用了多少分钟？"
```

预期回答为 **165分钟**。两次记录都要能对应同一件物品。后面再补充“时间记错了”，旧算式就会失效。没有明确的次日标记时，插件不会自动把较早的结束时刻算到第二天。

### 导入一段有署名的对话

[中文本地预设](chinese-local.patch.yml) 使用本机 19872 端口的向量服务。[配置与隐私](#配置与隐私) 里有启动方法。先在单人私聊中明确导入，再到同一工作区的新会话提问。

```powershell
$chat = @'
记忆导入对话
2026年12月1日下午3点
许青：春展最后选定的场地是哪儿？
沈明：松风美术馆。
'@
dsh headless --patch ./chinese-local.patch.yml $chat
dsh headless --patch ./chinese-local.patch.yml "春展最后选定的场地是哪儿？"
```

首行是导入命令，正文最多 2,000 个 UTF-16 代码单元，每条发言单独一行，至少两位。导入保留原文与署名。无署名内容、伪造的宿主角色、疑似凭据或某些行动请求会让整段无法写入。请只导入自己有权使用的内容。只有两行发言时，请保留导入命令。

**本地开发版的自动收录**　启用 `captureEpisodes: conversation` 后，单人私聊里一次发来的纯文本对话也可能作为带署名的整段引文保存。至少需要两个可识别的发言者、有人在另一人之后再次发言，并包含对话语气。引文只供原文检索，发言不会写成你的个人属性。使用[中文本地预设](chinese-local.patch.yml)会开启这项收录。若希望关闭对话原文收录，请移除配置中的 `captureEpisodes: conversation`。

## 工作原理

[Livo 论文第 3 节](https://arxiv.org/html/2611.16223v4#S3) 将长期状态与原始经历分开，回答时再按当前需要回查出处。上面的例子里，许青在提问，沈明在回答。插件按发言匹配，引用时能带上相邻的回答，保留双方的署名。它不会给当前用户增加“正在办画展”这个属性。原文检索遵守与个人记忆相同的身份、时间和删除限制。

**用户说过的数字，可以直接引用。需要推算的数字，要先核对条件。** 例如用户明确说过卖出 51 张明信片，一条原话就够了。只知道带了 60 张、剩 9 张时，还得确认没有赠送和损耗。回答前再核对原文、权限和后续更正。遇到插话时，插件也可能放弃本来能算出的结果。[查看正反例](test/composed-evidence.test.mjs) · [分摊与撤回](bench/desktop-core-validation/RC39.md)

插件沿用宿主模型，没有复现论文专门训练的 Mind 推理器和全部 40 个状态维度。

| 发生了什么 | 插件怎样处理 |
| --- | --- |
| 用户说出一件事 | [宿主接入](src/harness/plugin.ts) 等 DSH 确认消息进入日志，再提交本地事务。重复投递不会重复写入。 |
| 用户更正了说法 | [记忆库](src/memory) 保留新旧值、时间和出处。例如“排练室从西厢改到东厢”，现状和原值可以分别追溯。 |
| 用户在新会话里提问 | [检索器](src/retrieval) 先检查身份、工作区、角色、受众和时间，再按问题选状态，回查可见原话。 |
| 答案需要两段经历 | [中文推理](src/language/derived-answer.ts) 核对对象、数值和单位，可以计算结束时间、按组备料、物料消耗和剩余预算。证据有冲突时跳过直接计算。 |
| 用户只想改变回答方式 | [回答层](src/answer) 可只传达应采用的行为。导入的对话仅供引用，不能成为用户授权。 |

## 配置与隐私

- **存储**　默认位置为当前 profile 的 `mind-mem/memory.sqlite`，也可配置 `dbPath`。单人 headless 按系统用户、profile、工作区和角色隔离。Web 与 RPC 缺少稳定身份时默认按会话隔离。
- **模型**　插件沿用 DSH 的模型。模型端可能收到获准使用的证据，启用向量检索后向量端也会收到查询及可见候选。要让处理全程留在本机，请将模型与向量服务都指向本机。
- **删除**　`记忆删除 排练室` 会删除该字段及从同一条原话提取的其他字段。独立来源的其他字段仍可使用。为防止从旧对话里再次找出已删除的信息，**按键删除也会清空当前用户、当前角色截至删除时的全部对话引文和经历**，包括其他话题。用 `记忆删除 全部` 清除该范围的全部记忆。DSH 聊天记录、已发送的提示与独立备份需分别管理。[备份、删除检查点和校验恢复](OPERATIONS.md)

<details>
<summary><strong>启用中文语义检索和原话回查</strong></summary>

随包的 [中文配置](chinese-local.patch.yml) 需要兼容 OpenAI embeddings 的向量服务。若已有端点，修改 `semantic.url` 和 `semantic.model`，在写入和提问时都加载同一配置。此预设开启 `extractiveRecall`，遇到明确拒答时可能调用同一模型再读一次原话。端点凭据可通过 `semantic.apiKeyEnv` 指向的环境变量提供。

使用自带的 CPU 服务时，从 [BGE 中文量化模型](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/main) 取 `tokenizer.json` 和 `onnx/model_quantized.onnx`，将后者命名为 `bge.onnx`。把两个文件放在 `models/bge-small-zh-v1.5/` 下，在单独的终端运行以下命令。

```powershell
npm ci --prefix bench
node bench/embeddings.mjs ./models/bge-small-zh-v1.5 19872
```

另开一个终端，在仓库根目录试一次跨会话关系查询。

```powershell
dsh headless --patch ./chinese-local.patch.yml "我叫沈砚，顾遥是我的校对搭档。"
dsh headless --patch ./chinese-local.patch.yml "谁是沈砚的校对搭档？"
```

在单人专用环境开启 `captureEpisodes: conversation` 后，每个范围默认最多保留 512 条合格原话，最长 365 天。可用 `observationLimit` 和 `observationDays` 调整。关闭 `semantic.observationSearch` 可停用原话向量检索。[可选的本地重排配置](chinese-rerank.patch.yml) 还需要 19874 端口的重排服务。

</details>

<details>
<summary><strong>让单人 Web profile 跨会话共用记忆</strong></summary>

只在单人专用的 `cordis.patch.yml` 中设置固定身份。多人复用同一个 `userId` 会共享记忆。

```yaml
- id: dsh-mind-mem-plugin
  config:
    userId: personal
    roleId: assistant
    reasoner: true
```

`reasoner` 默认开启，`mind` 默认跟随它。两者都设为 `false` 可以关闭辅助模型调用。未配置向量服务时，仍可使用本地词项检索和直接属性查询。

</details>

## 复现成绩

| 想检查的内容 | 入口 |
| --- | --- |
| 中文全量、四类分项和按人物重采样的区间 | [RC44 两种写入](bench/perltqa-rc43/README.md) · [RC37 基线](bench/perltqa-rc37/README.md) |
| 英文检索、官方评分代码版本和问答抽样 | [LongMemEval-S 与 LoCoMo](bench/international-rc35/README.md) |
| 首答、失败案例与宿主安装 | [中文首答](bench/desktop-core-v18/README.md) · [RC41 至 RC44 回放与验收](bench/desktop-core-validation/RC41.md) · [历史测评](BENCHMARKS.md) |
| 历史版本和更早的公开测试 | [评测档案](BENCHMARKS.md) · [最初设计](DESIGN.md) |

以下命令可在仓库根目录运行。后两条离线校验已发布的分数和图表，不会调用模型。

```powershell
npm test
node bench/desktop-core-v1/verify-rc29.mjs
node bench/international-rc35/scorecard.mjs
```

[MIT 许可证](LICENSE)　·　[源码](src)　·　[反馈问题](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)
