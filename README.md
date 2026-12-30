<p align="center">
  <img src="docs/mindmem-hero.png" width="100%" alt="MindMem · DeepSeek Harness 的本地长期记忆插件">
</p>

<h1 align="center">新开一个会话，接着上次聊。</h1>

<p align="center">
  <strong>项目约定留在本机，回答有原话可查。</strong><br>
  为 DeepSeek Harness 设计 · 本地 SQLite · 跨会话关联 · 可选后量子密钥保护
</p>

<p align="center">
  <a href="#快速上手"><strong>安装 MindMem</strong></a>　·　<a href="#工作原理">架构图</a>　·　<a href="#后量子加密">隐私与加密</a>　·　<a href="#公开测评">对比 Mem0</a>　·　<a href="docs/guide.md">使用指南</a>　·　<a href="README.en.md">English</a>
</p>

**MindMem** 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的长期记忆插件。给不同项目记下不同的测试命令，改了约定就沿用新版本。开启私聊原话留存后，助手还能把几次对话里的线索连起来。沿用 DSH 里选好的模型，基础功能无需另搭向量数据库。

## 一台收音机，三条线索

> **你问**　周末交换市集上，换走我那台老收音机的人带来了什么点心？
>
> **DSH + MindMem**　椰蓉酥。

没有一条记录同时提到收音机和椰蓉酥。答案藏在三次不同的记录里。

| 从历史里找回的原话 | 得到的线索 |
| --- | --- |
| 周末交换市集上，阿漠换走了我的老收音机，阿葵拿走了风扇。 | 收音机 → **阿漠** |
| 交换市集大家都用贴纸当记号，阿葵是牵牛花，阿漠是蒲公英。 | 阿漠 → **蒲公英** |
| 市集点心盘上的贴纸代表带点心的人，蒲公英贴在椰蓉酥上，牵牛花贴在栗子饼上。 | 蒲公英 → **椰蓉酥** |

这是[真实 DSH 盲测的第 AP18 题](docs/dsh-ap-aq.md#一题找齐一题漏掉)。同一模型使用 Mem0 前五条原文时，缺了后两条线索，回答「不知道」。在这轮 **16 道跨记忆关联题**中，GLM5.3flash 搭配 MindMem 答对 **11 题**，搭配 Mem0 答对 **5 题**。

## 快速上手

**1. 安装正式版。** 在 DSH 的「插件」里启用「自定义插件索引」，在「发现」页添加下面的地址。搜索 **MindMem**，核对作者 `zhiruiai` 和版本 `1.0.0`，安装到你使用的配置。索引由项目作者维护。

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

**2. 在一个测试项目里记下约定。** 打开支持原生命令的 DSH 会话，逐行发送。第二条会更新第一条约定。

```text
/mindmem set test = npm test
/mindmem set test = pnpm test
```

**3. 新开会话，问同一个问题。** 保持同一用户、配置、工作目录和角色，发送下面这条命令。

```text
/mindmem get test
```

你会读到 **`pnpm test`**。这三步无需模型密钥，也不会执行测试命令。Web 和 RPC 在缺少稳定身份时默认按会话隔离，个人设备可参考[单人 Web 配置](docs/guide.md#让单人-web-profile-跨会话共用记忆)。

[下载 v1.0.0](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0) · [用临时环境试用](docs/guide.md#在临时环境中试用) · [从源码打包](docs/guide.md#从源码打包) · [配置中文原话回查](docs/guide.md#启用中文语义检索和原话回查)

## 工作原理

![MindMem 架构。DSH 接收用户输入，本地 SQLite 保存状态与来源，检索器按可见范围回查证据，交给 DSH 模型回答。可选混合密钥保护。](docs/mindmem-architecture.png)

| 你想做的事 | MindMem 如何配合 |
| --- | --- |
| **切换项目** | 在前端目录读到 `pnpm test`，在后端目录读到 `pytest -q`。[查看工作区隔离示例](docs/guide.md#给不同项目保存各自的测试命令) |
| **更新约定** | 把周报日改为周四。当前值和历史来源分开保存，回查时核对更正、撤回和有效期。[用中文管理约定](docs/guide.md#用中文管理约定) |
| **追溯一段讨论** | 从带署名的对话里找回是谁说了什么，保留说话人，避免将他人的「我」当成你的个人资料。[导入对话](docs/guide.md#导入一段有署名的对话) |
| **连接分散的线索** | 在获准读取的私聊原话里，沿人名、物品和事件继续查找，按时间整理证据，再交给回答模型。[配置跨记录检索](docs/guide.md#在中文私聊中复核跨记录线索) |
| **复用一套流程** | 打包时曾漏查版本号？下次在对应步骤提醒你。连续两次反馈成功后，你可以采纳这条检查，也可以撤回。[试用流程记忆](docs/guide.md#试用流程记忆)（源码候选版，默认关闭） |

<details>
<summary><strong>开发者视图 · 写入、回查与回答的分工</strong></summary>

```mermaid
flowchart TD
    A["DSH 消息"] --> B["识别用户、工作区与角色"]
    B --> C["写入检查"]
    C --> D[("SQLite · 当前状态与来源")]
    C -->|开启留存| E[("SQLite · 私聊原话")]
    B --> F["读取可见记录"]
    D --> F
    E --> F
    F --> G["按当前问题筛选状态、回查原话"]
    F -. 可选 .-> H["语义检索"]
    H --> G
    G --> I["复核权限、更正、撤回和时效"]
    I --> J["按预算整理证据"]
    J --> K["由 DSH 选择的模型回答"]
```

两个存储节点代表同一记忆库里的不同记录。原生命令可以直接读写字段。语义候选只供模型核对，不能直接当作已证实的答案。

[DSH 接入](src/harness) · [存储](src/memory) · [检索](src/retrieval) · [回答校验](src/answer) · [设计说明](DESIGN.md)

</details>

这是独立的 TypeScript 实现，借鉴了 Livo 团队 [MindMem 论文](https://arxiv.org/abs/2611.16223) 中把状态关联到原始经历、按当下需要回查证据的思路。插件使用宿主模型，没有复现论文训练的专用选择器。[论文作者仓库](https://github.com/jiazhicheng7-ctrl/MindMem) · [实现与论文的差异](docs/livo-evidence.md)

## 后量子加密

**记忆存在自己的设备上，换机时也能带走加密备份。** Windows x64 和 [Linux x64](docs/linux-encryption.md) 的当前源码提供四种模式。

| 模式 | 数据库 | 使用场景 |
| --- | --- | --- |
| `off` · 默认 | 明文 SQLite | 试用，或由外部环境保护数据文件 |
| `local` | AES-256 加密数据页，逐页校验 | Windows 使用 DPAPI，Linux 使用系统钥匙串或 systemd 凭据 |
| `pq` | 同样的数据页加密，另用 X25519 + [ML-KEM-768](https://csrc.nist.gov/pubs/fips/203/final) 混合保护密钥 | 保留离线恢复私钥，支持加密备份与换机恢复 |
| [`vault` 保险库](docs/privacy-encryption.md#保险库) | 在 `pq` 基础上增加独立口令，恢复私钥另设口令 | 日常解锁同时需要设备凭据和口令。只用显式命令，默认闲置 5 分钟上锁 |

**[双库协同](docs/privacy-encryption.md#双库协同)**　给 `local` 或 `pq` 普通库配上独立的 `vaultPath`。普通偏好和项目约定照常自动记忆、跨会话召回。识别到的私人字段单独处理，锁上保险库也不影响日常对话。

Windows 桌面部署可查阅[双库冷启动实测与可选 DSH 宿主补丁](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/blob/main/patches/dsh-app-boot/RESULTS.md)。补丁需单独安装，完整启动额外耗时 P95 尚未达到 50 毫秒。

单独使用 `vault` 时关闭自动采集和模型注入。私密正文仅在本机 Headless 终端显示，命令历史和 Web 只收回执。自动识别有边界，未标记的敏感资料请用[专用启动器](docs/privacy-encryption.md#双库协同)明确存入保险库。需要 Node.js 24.7+ 和含 `scripts/vault.mjs` 的构建。

后量子保护在打开连接时解封密钥。日常读写复用连接。在一次 Windows x64 单进程测试中，`pq` 开库 P95 为 **34.35 毫秒**，比 `local` 多 **2.31 毫秒**。这里只计开库阶段。[测试环境与并发数据](docs/encryption-results.md)

> [!IMPORTANT]
> 加密默认关闭，**插件索引安装的 v1.0.0 不包含加密功能**。如需使用，请选择包含原生依赖的预览构建。[Linux 部署与实测](docs/linux-encryption.md) · [新建加密库](docs/privacy-encryption.md#新建与启用) · [迁移已有库](docs/privacy-encryption.md#切换模式与更换密钥) · [备份与恢复](docs/privacy-encryption.md#独立备份与恢复)

## 公开测评

### 真实问答表现

**两批新题、两个模型，MindMem 的最终首答均领先 Mem0 OSS 原文模式。** 每批从 400 条中文合成历史中出 24 题。双方使用同一回答模型、同一问题和同样的输出上限。两次独立 AI 盲评对 288 份回答的判定一致。

| 回答模型 | 记忆系统 | 第一批 | 第二批 | 首答正确率 |
| --- | --- | ---: | ---: | ---: |
| qwen 3.5 27B | **MindMem** | **10/24** | **11/24** | **43.8%** |
| qwen 3.5 27B | Mem0 Top 5 | 7/24 | 5/24 | 25.0% |
| GLM5.3flash | **MindMem** | **19/24** | **19/24** | **79.2%** |
| GLM5.3flash | Mem0 Top 5 | 18/24 | 17/24 | 72.9% |

本轮用开发版 `4161183` 和 Mem0 OSS 3.3.1 的 `infer=false` 模式对照。GLM5.3flash 的数量与时间题合计落后 3 题，跨记忆关联多答对 6 题。总样本较小，结论仅适用于本轮设置。[逐题结果、成本与限制](docs/dsh-ap-aq.md) · [其他轮次中 Mem0 领先的案例](bench/v21/README.md)

### 中文原文检索

在 [PerLTQA](https://aclanthology.org/2024.sighan-1.18/) 的 8,593 道公开中文题上，MindMem RC8 有 **5,566** 次把标注原文排在第一位，Mem0 原文模式为 **4,330** 次，首条命中率分别为 **64.77% 和 50.39%**。这项测试衡量检索，开发时看过题目，Mem0 使用同题历史排名。多人对话的前两条命中率仍落后。[方法与分项](bench/v14/README.md) · [原始统计](bench/v14/perltqa/summary.json)

[本地小模型对照](docs/dsh-zh-48.md) · [LongMemEval 与 LoCoMo](bench/international-rc35/README.md) · [评测档案](BENCHMARKS.md)

## 配置与隐私

- **版本**　索引安装的是 [v1.0.0](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0)。源码为 `1.1.0-rc.17`，需要 Node.js 24 或更高版本。上面的新题成绩与加密功能对应开发构建。
- **存储**　默认数据库为当前配置下的 `mind-mem/memory.sqlite`。旧明文库需显式迁移，迁移后仍须自行管理原文件。请将恢复私钥与备份分开保管。
- **模型**　远程回答模型可能收到问题和原话，向量服务也可能收到候选记录。全本地运行需选用本地模型，并关闭向量检索或使用本地向量服务。

> [!WARNING]
> 默认执行 `/mindmem forget test` 会删除该字段和同源字段，还会清空当前用户、当前角色截至删除时的**全部对话引文和经历**，包括其他话题。DSH 日志与独立备份需分别管理。[删除范围与保留选项](docs/guide.md#保留无关字段的原话) · [运维指南](OPERATIONS.md)

## 一起改进中文记忆

遇到助手忘记约定、认错人或算错时间？欢迎用虚构数据[提交一个最小例子](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues/new)。附上前几次说过的话、新会话中的问题和期待的答案，请勿上传真实聊天、密钥或数据库。

[使用指南](docs/guide.md) · [开发与设计](DESIGN.md) · [图标库](docs/icons/README.md) · [持续集成](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml)

## 许可证

自 `0.13.0-rc.46` 起采用源码可用许可证 **[MITNC-1.0 · MIT + NO CLAUDE](LICENSE)**。第 2 条列明的排除对象不获授权。使用、修改和分发请遵守完整条款。此前已发布的 MIT 版本和第三方依赖保留各自许可。[许可证来源](https://github.com/the-shop/mitnc)
