<p align="center">
  <img src="docs/mindmem.svg" width="80" height="80" alt="">
</p>

<h1 align="center">MindMem</h1>

<p align="center">
  <strong>DeepSeek Harness 的本地长期记忆插件</strong><br>
  记得上次的改动，分得清手头的项目。
</p>

<p align="center">
  <a href="#快速上手">快速上手</a> · <a href="#公开测评">实测成绩</a> · <a href="docs/guide.md">使用指南</a> · <a href="README.en.md">English</a>
</p>

**这个项目怎么跑测试？** `web/` 刚从 `npm test` 改用 `pnpm test`，`api/` 还在用 `pytest -q`。下次打开终端，用同一条命令就能查到各自的约定。

![在两个工作目录中执行 /mindmem get test，web 返回 pnpm test，api 返回 pytest -q。](docs/workspaces.svg)

上图是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 独立进程的实测结果。这里的 `test` 是自定义字段，查询只返回保存的文字，不会执行测试。

`dsh-mind-mem-plugin` 支持中文和英文，数据保存在本机 SQLite。你可以直接管理项目约定，也可以让助手在新会话中回查原话。基础读写无需模型密钥或向量数据库。

## 快速上手

### 在 DSH 中安装

在「插件」里启用「自定义插件索引」，到「发现」页添加下方地址。搜索 **MindMem**，核对作者 `zhiruiai` 后安装到需要的配置。这个索引由项目作者维护。

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

在支持原生命令的会话中，逐条输入下面三行。最后一条应返回 **`pnpm test`**。Web 默认按会话隔离，跨会话使用请先看[单人 Web 配置](docs/guide.md#让单人-web-profile-跨会话共用记忆)。

```text
/mindmem set test = npm test
/mindmem set test = pnpm test
/mindmem get test
```

### 在临时环境中试用

也可以直接从源码试用，无需先在插件市场安装。准备好 Node.js 24、Git、DSH 和 pnpm，在新终端中选择一组命令。仓库已包含编译产物，每次读写都会启动新的 DSH 进程。

<details>
<summary><strong>Windows · PowerShell</strong></summary>

```powershell
git clone --depth 1 https://github.com/zhiruiai/dsh-livo-mind-mem-plugin.git
cd dsh-livo-mind-mem-plugin

$env:DSH_HOME = Join-Path $env:TEMP ("mindmem-" + [guid]::NewGuid().ToString("N"))
dsh.cmd headless --dump-config | Out-Null
dsh.cmd plugin --profile headless add "link:$((Get-Location).Path)"
$patch = (Resolve-Path './headless-admin.patch.yml').Path

dsh.cmd headless --patch $patch "/mindmem set test = npm test"
dsh.cmd headless --patch $patch "/mindmem set test = pnpm test"
dsh.cmd headless --patch $patch "/mindmem get test"
```

</details>

<details>
<summary><strong>macOS / Linux · Bash</strong></summary>

```bash
git clone --depth 1 https://github.com/zhiruiai/dsh-livo-mind-mem-plugin.git
cd dsh-livo-mind-mem-plugin

export DSH_HOME="$(mktemp -d)"
dsh headless --dump-config >/dev/null
dsh plugin --profile headless add "link:$PWD"
patch="$PWD/headless-admin.patch.yml"

dsh headless --patch "$patch" "/mindmem set test = npm test"
dsh headless --patch "$patch" "/mindmem set test = pnpm test"
dsh headless --patch "$patch" "/mindmem get test"
```

</details>

**验证隔离。** 读到 `pnpm test` 后，在同一终端执行 `cd docs`，只重跑最后一行，应看到 `No memory for test`。执行 `cd ..` 回到仓库根目录再查，原值仍在。

关闭终端会结束当前配置选择，临时目录仍在。日常使用请换成持久配置，链接安装时需保留源码目录。[打包安装](docs/guide.md#从源码打包) · [部署与恢复](OPERATIONS.md)

## 工作原理

**当前约定和当时的原话，回答的是两种问题。** 现在跑测试用什么命令，看最新的有效值。想弄清一次决定是谁提出的，就需要回到那段对话。

| 你想做的事 | MindMem 如何处理 |
| --- | --- |
| 更新一条约定 | [记忆库](src/memory)记录新值、时间和来源。普通聊天中的写入要等[宿主确认消息](src/harness/plugin.ts)。 |
| 找到一句话的出处 | 在个人配置中启用原话留存后，可以[导入署名对话](docs/guide.md#导入一段有署名的对话)。检索时保留说话人，问题和相邻的回答可一起取回。 |
| 跨会话接着问 | [检索器](src/retrieval)先按身份、角色和工作区限定可读范围，再找相关状态与原话。部分[中文时间和数量问题](test/composed-evidence.test.mjs)能在条件齐全时直接计算。 |

设计借鉴了 Livo 团队的 [MindMem 论文](https://arxiv.org/abs/2611.16223)。这是面向 DSH 的独立 TypeScript 实现，使用宿主模型，未复现论文专门训练的推理器及全部状态维度。[论文作者仓库](https://github.com/jiazhicheng7-ctrl/MindMem) · [设计笔记](DESIGN.md)

## 公开测评

[PerLTQA](https://aclanthology.org/2024.sighan-1.18/) 有 8,593 道中文题。采用自动写入时，MindMem RC45 的首条检索结果命中参考原文 **5,420 次**，比 Mem0 OSS 原文模式多 1,090 次。其中 1,003 次来自事件类问题。

| 指标 | MindMem RC45 | Mem0 OSS 3.3.1 |
| --- | ---: | ---: |
| 首条命中 | **63.07%** | 50.39% |
| 前两条内命中 | **73.37%** | 70.62% |
| 检索耗时中位数 · 958 题现场复测 | 18.02 ms | **8.98 ms** |

双方使用同一款本地 BGE。Mem0 使用 `infer: false`，全量对照沿用经校验的逐题排名，现场复测的排序与全量记录一致。开发时已看过公开题。前两条命中率差异的 95% 置信区间包含零。

### 真实问答表现

换成 36 道独立编写的中文新题，在真实 DSH 和本地 Qwen2.5-1.5B 上，MindMem 答对 **13** 道，Mem0 答对 **12** 道。双方都正确拒答了 12 道信息不足题，跨记录计算题都未答对。这个结果还不能证明最终回答稳定领先。

[完整测评与局限](docs/rc45-results.md) · [原始计数](docs/rc45-metrics.json) · [LongMemEval 与 LoCoMo 历史成绩](bench/international-rc35/README.md) · [评测档案](BENCHMARKS.md)

## 配置与隐私

- **数据存放在哪里？** 默认在当前 profile 的 `mind-mem/memory.sqlite`。数据库和备份含明文，请限制文件访问权限。个人 headless 按系统用户、profile、工作目录、智能体预设和角色隔离。多人 Web 或 RPC 不要共用固定的 `userId`。
- **原话会离开本机吗？** 使用远程模型时，问题和可见原话可能发送给服务商。要在本机完成处理，请使用本地回答模型。若开启向量检索，也请使用[本地向量服务](docs/guide.md#启用中文语义检索和原话回查)。

> [!WARNING]
> **删除前先确认范围。** `/mindmem forget test` 会清除该字段及同一来源的关联字段，还会清空当前用户、当前角色截至删除时的**全部对话引文和经历**，包括其他话题。DSH 日志与独立备份需另行管理。

**当前候选版 `0.13.0-rc.45`** 已通过 562 项自动化测试，在 DSH `0.2.2-rc.1` 与 `0.2.2-rc.5` 上验证了 CLI 和 Web。上线前请在目标磁盘[演练备份与恢复](OPERATIONS.md)，金额、日期和人员归属请核对原文。

---

[MIT 许可证](LICENSE) · [持续集成](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml) · [图标库](docs/icons/README.md) · [反馈问题](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)
