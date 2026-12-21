<p align="center">
  <img src="docs/mindmem.svg" width="88" height="88" alt="MindMem">
</p>

<h1 align="center">MindMem</h1>

<p align="center">
  <strong>换个会话，接着上次的约定聊。</strong><br>
  为 DeepSeek Harness 设计的本地长期记忆插件
</p>

<p align="center">
  <a href="https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml"><img alt="DSH integration" src="https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml/badge.svg?branch=main"></a>
  <a href="src/harness/plugin.ts"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white"></a>
  <a href="OPERATIONS.md"><img alt="Local SQLite" src="https://img.shields.io/badge/SQLite-local-087f78?logo=sqlite&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-0a1e2c"></a>
</p>

<p align="center">
  <a href="#快速上手">快速上手</a> · <a href="#公开测评">实测成绩</a> · <a href="docs/guide.md">使用指南</a> · <a href="OPERATIONS.md">部署与恢复</a> · <a href="README.en.md">English</a>
</p>

**排练室临时换了地方，明天该去哪儿？** 你可以关掉终端，明天在同一个项目里重新打开 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)。MindMem 记得最后一次更正。

| 第一次会话 | 第二次会话 | 新会话 |
| :--- | :--- | :--- |
| `记忆设置 排练室=西厢` | `记忆设置 排练室=东厢` | `记忆查询 排练室` → **东厢** |

`dsh-mind-mem-plugin` 支持中文和英文，把记忆保存在本机 SQLite。基础读写无需模型密钥，也无需单独部署向量数据库。

- **记住项目约定。** 为不同工作区保留各自的测试命令、交付格式和个人偏好。改口后，新会话可以用上更新后的值。
- **回到原话。** 导入有署名的对话后，能一起找回问题和相邻的回答。比如许青问展览在哪办，沈明说“松风美术馆”，引用时保留两个人的署名。[试试这段对话](docs/guide.md#导入一段有署名的对话)
- **自己管理记忆。** 通过 `/mindmem` 直接写入、查询和删除，用随包工具检查数据库、创建快照和验证恢复。[查看删除范围](#配置与隐私)

## 快速上手

**已有 DSH？** 在「插件 → 自定义插件索引」启用自定义来源，在「发现」页添加下方地址，搜索 **MindMem**。这是由 `zhiruiai` 维护的作者索引。

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

**想先体验？** 用 Node.js 24、Git、已安装的 DSH 和 pnpm，打开一个新终端。以下演示使用独立的临时配置和仓库已编译的代码。每条 `dsh headless` 命令都启动新进程，直接读写记忆，全程无需调用回答模型。

```sh
git clone --depth 1 https://github.com/zhiruiai/dsh-livo-mind-mem-plugin.git
cd dsh-livo-mind-mem-plugin
```

**Windows · PowerShell**

```powershell
$env:DSH_HOME = Join-Path $env:TEMP ("mindmem-" + [guid]::NewGuid().ToString("N"))
dsh.cmd headless --dump-config | Out-Null
dsh.cmd plugin --profile headless add "link:$((Get-Location).Path)"
$patch = "./headless-admin.patch.yml"
dsh.cmd headless --patch $patch "/mindmem set 排练室 = 西厢"
dsh.cmd headless --patch $patch "/mindmem set 排练室 = 东厢"
dsh.cmd headless --patch $patch "/mindmem get 排练室"
```

<details>
<summary><strong>macOS / Linux · Bash</strong></summary>

```bash
export DSH_HOME="$(mktemp -d)"
dsh headless --dump-config >/dev/null
dsh plugin --profile headless add "link:$PWD"
patch=./headless-admin.patch.yml
dsh headless --patch "$patch" "/mindmem set 排练室 = 西厢"
dsh headless --patch "$patch" "/mindmem set 排练室 = 东厢"
dsh headless --patch "$patch" "/mindmem get 排练室"
```

</details>

最后一条命令应输出 **`东厢`**。保持当前工作目录和 profile 不变，再查一次就能验证记忆仍在。关闭这个终端即可结束临时配置选择。日常安装请使用持久目录，并保留链接指向的仓库。

[配置中文语义检索](docs/guide.md#启用中文语义检索和原话回查) · [使用单人 Web 记忆](docs/guide.md#让单人-web-profile-跨会话共用记忆) · [打包安装](docs/guide.md#从源码打包)

## 工作原理

MindMem 将**现在仍然有效的事实**和**当时说过的原话**分开保存。问“明天去哪排练”时，最新的场地最重要。问“原来订在哪里”时，旧记录也有用。

1. **写入**　[DSH 插件](src/harness/plugin.ts) 等宿主确认消息进入日志，再将事实、时间和来源写入[本地记忆库](src/memory)。
2. **回忆**　[检索器](src/retrieval) 在当前身份和工作区允许的范围内选择相关记录，必要时回查可见原话。
3. **回答**　[回答模块](src/answer) 在发送前复核证据。部分中文时间、数量和费用问题能按明确的条件[直接计算](test/composed-evidence.test.mjs)。

设计借鉴了 [Livo 团队的 MindMem 论文](https://arxiv.org/abs/2611.16223)。本项目是面向 DSH 的独立 TypeScript 实现，沿用宿主模型，未复现论文专门训练的推理器和全部状态维度。[论文作者仓库](https://github.com/jiazhicheng7-ctrl/MindMem) · [设计笔记](DESIGN.md)

## 公开测评

在 [PerLTQA](https://aclanthology.org/2024.sighan-1.18/) 的 **8,593 道中文题**上，MindMem RC45 自动写入后，第一条检索结果命中参考来源 **5,420 次**，比 Mem0 OSS 的原文模式多 **1,090 次**。其中 1,003 次来自事件类问题。

[![中文 PerLTQA 检索命中率。首条结果 MindMem 63.07%，Mem0 50.39%。前两条结果 MindMem 73.37%，Mem0 70.62%。](docs/rc45-retrieval.svg)](docs/rc45-results.md)

双方使用相同的本地 BGE，Mem0 OSS 3.3.1 采用 `infer: false`。全量对照沿用经校验的 Mem0 排名，另取 958 题现场复测，排序一致。前两条命中率差异的置信区间包含零。现场复测中 Mem0 检索更快，中位耗时为 8.98 ms，MindMem 为 18.02 ms。

### 真实问答表现

**找回原话之后，还得答对问题。** 在真实 DSH 和本地 Qwen2.5-1.5B 上，独立编写的 36 道中文新题中，MindMem 答对 **13** 道，Mem0 答对 **12** 道，差异不足以证明稳定领先。双方都正确拒答了 12 道信息不足题，跨记录计算仍是短板。

[完整对照与限制](docs/rc45-results.md) · [本轮数据](docs/rc45-metrics.json) · [LongMemEval 与 LoCoMo 历史结果](bench/international-rc35/README.md) · [历次测评](BENCHMARKS.md)

## 配置与隐私

- **本地存储**　默认使用当前 profile 的 `mind-mem/memory.sqlite`。库和备份含明文，请限制文件访问权限。使用远程模型时，问题和选中的证据可能发送给服务商。全程离线处理需要把回答模型和已启用的向量服务都放在本机。
- **身份隔离**　个人 headless 按系统用户、profile、工作区和角色分隔。Web 和 RPC 没有稳定身份时默认按会话隔离。多人环境不要共用固定 `userId`。
- **删除范围**　按字段删除会同时清除同一来源的关联字段，以及当前用户、当前角色截至删除时的**全部对话引文和经历**，包括其他话题。DSH 会话日志和独立备份需另行管理。

本版为 **0.13.0-rc.45** 候选版本。562 项自动化测试通过，已在 DSH `0.2.2-rc.1` 和 `0.2.2-rc.5` 验证 CLI 与 Web。部署前请在目标磁盘上演练备份和恢复，金额、期限及人员归属仍需核对原文。[运维手册](OPERATIONS.md)

---

[MIT 许可证](LICENSE) · [图标库](docs/icons/README.md) · [开发与复测](docs/rc45-results.md#如何核对) · [反馈问题](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues) · [贡献代码](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/pulls)
