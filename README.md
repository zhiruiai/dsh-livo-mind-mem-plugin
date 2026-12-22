<h1 align="center">
  <img src="docs/mindmem-banner.svg" width="960" alt="MindMem · DeepSeek Harness 的本地长期记忆插件">
</h1>

<p align="center">
  <strong>给 DeepSeek Harness 装上长期记忆。</strong><br>
  开个新会话，接着上次聊。
</p>

<p align="center">
  <a href="#快速上手"><strong>立即安装</strong></a> · <a href="#公开测评">对比 Mem0</a> · <a href="docs/guide.md">使用指南</a> · <a href="README.en.md">English</a>
</p>

**[MindMem v1.0.0](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0)** 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的本地记忆插件。中英文对话沿用你选好的模型，记忆存进本机 SQLite，无需另搭向量数据库。**[MITNC-1.0 · NO CLAUDE](#许可证)**

**中文检索，首条多命中 1,090 题。** 在 [PerLTQA 的 8,593 道中文题](#公开测评)里，MindMem 有 **5,420** 道把正确原文排在第一位，Mem0 OSS 原文模式为 **4,330** 道。

## 一盒茶，三次会话

> **第一次**　我把阳台上的花分给了邻居，桂花给了方姨，茉莉给了吴叔。<br>
> **第二次**　我收到一盒邻居送来的茶叶，是领走桂花的那位给我的。<br>
> **新会话**　谁送了我茶叶？
>
> **DSH　方姨**

你从没说过「方姨送了我茶叶」。人名在第一次聊天里，回礼在第二次。MindMem 找回两句原话，按时间顺序交给模型。

这是 RC45 在真实 DSH 上答对的一道中文合成题。[看模型读到了什么](docs/rc45-results.md#一盒茶的原始记录) · [动手试试跨会话计算](docs/guide.md#试试跨会话计算)

## 哪些事值得记住？

- **写代码，少交代一遍项目背景。** 前端刚换成 `pnpm test`，后端仍用 `pytest -q`。在各自目录查同一个字段，就能拿到[各自的测试命令](docs/guide.md#给不同项目保存各自的测试命令)。
- **改了主意，助手跟着更新。** 周报改到周四交？[用中文告诉它](docs/guide.md#用中文管理约定) `记忆设置 周报日=周四`。下次发 `记忆查询 周报日` 就能查到新安排。
- **跟进讨论，分清谁说了什么。** [导入带署名的对话](docs/guide.md#导入一段有署名的对话)，找回「春展在哪儿办」旁边那句「松风美术馆」。同事口中的「我」也不会写进你的个人资料。

## 快速上手

在 DSH 的「插件」里启用「自定义插件索引」，将下方地址添加到「发现」页。搜索 **MindMem**，核对作者 `zhiruiai` 和版本 `1.0.0`，安装到你使用的配置。索引由项目作者维护。

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

在支持原生命令的会话里逐条输入。最后一行会返回 **`pnpm test`**。这三步无需模型密钥，也不会执行测试命令。

```text
/mindmem set test = npm test
/mindmem set test = pnpm test
/mindmem get test
```

Web 默认按会话隔离。想在自己的设备上跨会话接着聊，请先看[单人 Web 配置](docs/guide.md#让单人-web-profile-跨会话共用记忆)。

[从正式版安装](docs/guide.md#从正式版安装) · [在临时环境试用](docs/guide.md#在临时环境中试用) · [开启中文原话回查](docs/guide.md#启用中文语义检索和原话回查) · [从源码打包](docs/guide.md#从源码打包)

## 公开测评

**哪类记忆最容易找回原文？** 在 [PerLTQA](https://aclanthology.org/2024.sighan-1.18/) 的 4,501 道中文事件题中，MindMem 有 3,327 次把标注原文排在第一，比 Mem0 原文模式多 **935 次**。多人对话仍有差距。

| 中文原文检索 | MindMem 1.1 RC8 自动写入 | Mem0 OSS 3.3.1 原文写入 |
| --- | ---: | ---: |
| 事件首条命中 · 4,501 题 | **73.92%** | 53.14% |
| 全部首条命中 · 8,593 题 | **64.77%** | 50.39% |
| 全部前两条命中 | **74.69%** | 70.62% |
| 多人对话前两条命中 · 2,838 题 | 58.25% | **61.66%** |

使用同款本地 BGE，Mem0 沿用经校验的 `infer: false` 历史排名。开发时看过公开题。全量首条命中率领先 **14.38 个百分点**，按人物配对计算的 95% 区间为 10.67 至 17.26。前两条差异的区间包含零。

### 两条记忆，能拼出一个答案吗？

先说「钱波种的是丝瓜」，隔一次会话再说「我把梯子借给了种丝瓜的邻居」。问「我把梯子借给了谁？」时，MindMem 在真实 DSH 中回答了 **钱波**。

| 中文首答 · 同一本地 Qwen3-4B | MindMem | Mem0 原文 | Mem0 提取 |
| --- | ---: | ---: | ---: |
| 第一批新题 · RC8 | 7/24 | 8/24 | 7/24 |
| 第二批新题 · RC9 | **13/24** | 10/24 | 7/24 |
| 其中有确定答案的题 · RC9 | **7/18** | 4/18 | 2/18 |

**怎样理解这个领先？** 评分要求只给答案。RC9 独得分的 4 道题里，原文组都在长答中写出了正确结论。单看内容，原文组表现更好。[逐题查阅这两轮回答](bench/v14/README.md)。

### 付款时间和出票时间，能分清吗？

上午 08:58 买了第一张票，09:07 收到出票通知，09:31 支付第二张。还有一张昨天替姐姐买的票。隔一次会话再问「今天两次付款相隔多久」，MindMem 在真实 DSH 中答对了 **33 分钟**。在这轮 16 道中文新题里，时间推算和人物关系各答对 **4/4**。

| 真实 DSH 首答 · 允许解释，按最终结论计分 | MindMem | Mem0 原文 | Mem0 提取 |
| --- | ---: | ---: | ---: |
| [RC11 · 第一批新题](bench/v16/README.md) | **13/16** | 12/16 | 5/16 |
| [RC12 · 独立确认](bench/v17/README.md) | 11/16 | **13/16** | 7/16 |
| [RC13 · 第三批新题](bench/v18/README.md) | **13/16** | 12/16 | 5/16 |
| 其中有明确答案 · RC13 | **10/12** | **10/12** | 4/12 |
| 其中信息不足，应该拒答 · RC13 | **3/4** | 2/4 | 1/4 |

**多答对的一题来自正确拒答。** RC13 与原文组在可答题上打平。数量题仍以 2/4 落后于原文组的 3/4。MindMem 两题、原文组一题达到长度上限，都计入失分。两份独立 AI 盲审与程序对 48 份回答的判定完全一致。三轮都是项目自编的小样本，各用不同题目，尚不足以证明稳定领先。

[逐题核查原话与回答](bench/v18/dsh/stress.json) · [两份盲审和失分分析](bench/v18/README.md) · [模型用量与复核方法](bench/v18/dsh/README.md)

[上轮逐题回答与复跑方法](bench/v13/README.md) · [旧版延迟与原始记录](docs/rc45-results.md) · [LongMemEval 与 LoCoMo 历史成绩](bench/international-rc35/README.md) · [评测档案](BENCHMARKS.md)

## 工作原理

**「现在怎么做」和「当时怎么说」分开记。** [记忆库](src/memory)保存当前约定、时间和来源。开启对话留存后，还能回查原话。[检索器](src/retrieval)先按身份、工作区和角色限定范围，再把相关记录交给 DSH。

这个独立 TypeScript 实现借鉴了 Livo 团队的 [MindMem 论文](https://arxiv.org/abs/2611.16223)，使用宿主模型，覆盖了论文中的部分记忆机制。[论文作者仓库](https://github.com/jiazhicheng7-ctrl/MindMem) · [设计笔记](DESIGN.md)

## 配置与隐私

[v1.0.0 正式版](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0) 通过 562 项自动化测试，并在 DSH `0.2.2-rc.1` 和 `0.2.2-rc.5` 验证了 CLI 与 Web。部署前请在目标磁盘[演练备份与恢复](OPERATIONS.md)。

- **本地存储**　当前配置下的 `mind-mem/memory.sqlite` 和备份含明文。请限制访问权限，多人 Web 或 RPC 环境请分配独立身份。
- **模型可见范围**　远程模型或向量服务可能收到问题与选中的原话。全程在本机处理需要使用本地回答模型，并关闭向量检索或使用[本地向量服务](docs/guide.md#启用中文语义检索和原话回查)。

> [!WARNING]
> 默认执行 `/mindmem forget test` 会删除该字段及同源关联字段，还会清空当前用户、当前角色截至删除时的**全部对话引文和经历**，包括其他话题。DSH 日志与独立备份需另行管理。

**源码预览 · `1.1.0-rc.14`**　一次说手头有 30 块木板，后来领了 8 块、用掉 6 块、又送出 5 块。问「还剩多少」时，只找两条记录很容易漏算。启用私聊对话留存后，MindMem 可以把同一批物料的最多四条原话交给模型核对。[原理与边界](docs/livo-evidence.md) · [真实 DSH 对照与逐题回答](bench/v18/README.md)

本版还支持中文分摊、批量余量、停留时间、排班交接，以及[选择保留独立字段的原话](docs/guide.md#保留无关字段的原话)。插件索引仍默认安装正式版 `1.0.0`。

[中文实测与逐题回答](bench/v11/README.md)　RC2 在两组已见题上分别答对 13/24、19/36。另 16 道新题只答对 4 道应拒答题，与正式版和 Mem0 原文写入组持平。RC3 收紧了跨活动和职责变更时的人物判断。

## 一起改进中文记忆

遇到一句助手本该记住、却没记住的话？欢迎[提交一个最小例子](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues/new)，写下前两次对话、你的追问和期望回答。请使用虚构的姓名和项目，去掉所有凭据。

## 许可证

自 `0.13.0-rc.46` 起，MindMem 采用源码可用许可证 **[MITNC-1.0（MIT + NO CLAUDE）](LICENSE)**。本次变更不追溯已发布的 MIT 版本。第三方依赖和数据集沿用各自的许可。

- **排除范围**　Anthropic、其关联方及第 2 条列明的其他排除对象不获授权，包括为其利益运行的 Claude、Claude Code 等系统。
- **独立用户**　符合条款的个人和企业可使用、修改、分发和商用，也可为自身独立用途选择工具。这不会授予 Anthropic 留存内容、训练模型或评测的权利。
- **再分发**　请保留版权声明、授权声明和第 2 条排除条款。衍生作品也须遵守第 2 条。完整条件以 [LICENSE](LICENSE) 为准。

[许可证来源](https://github.com/the-shop/mitnc) · [持续集成](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml) · [图标库](docs/icons/README.md) · [全部问题](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)
