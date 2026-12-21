# 在 DeepSeek Harness 中使用 MindMem

[返回首页](../README.md) · [部署、备份与恢复](../OPERATIONS.md) · [问题反馈](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)

## 选择安装方式

建议先按[首页示例](../README.md#快速上手)在独立的 headless 环境中验证，确认读写正常后再选择日常使用的 profile。示例命令中的相对路径均以仓库根目录为准。

### 从插件索引安装

在 DSH 的「插件」中启用「自定义插件索引」，在「发现」页添加以下地址，搜索 **MindMem**。请核对作者 `zhiruiai`、源码和版本。这个索引由作者维护。

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

[社区目录](https://deepseekplugin.org/plugins/submitted?slug=zhiruiai-2f-dsh-2d-livo-2d-mind-2d-mem-2d-plugin) · [DSH 索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

### 从源码打包

新克隆的仓库包含已经编译好的 `lib/`。在没有修改源代码的情况下，以下 PowerShell 命令可直接打包，再安装到当前 `DSH_HOME` 的 headless profile。安装会修改所选 profile，使用前请确认环境。若修改过 TypeScript，先运行 `npm ci --ignore-scripts` 和 `npm run build`。

```powershell
$packageFile = npm.cmd pack --ignore-scripts --silent
dsh.cmd plugin --profile headless add "file:$((Resolve-Path $packageFile).Path)"
```

Web 使用 `--profile web`。链接安装时要保留仓库路径，更新后重新构建并重启 DSH。文件安装时也请保留包管理器使用的文件路径。插件运行在宿主内，使用 ES modules、Cordis 和 `node:sqlite`。

## 日常使用

在已配置回答模型的同一工作区，可以在普通会话中逐条发送以下中文指令。每一行独占一条消息。

```text
记忆设置 测试命令=npm test
记忆设置 测试命令=pnpm test
记忆查询 测试命令
```

如需直接查看存储结果，请在同一个 headless profile 和工作目录中使用 `dsh headless --patch ./headless-admin.patch.yml "/mindmem get 测试命令"`。这条命令不调用模型。补丁路径相对于仓库根目录，若在其他目录运行，请使用补丁的绝对路径。使用 `/mindmem forget 测试命令` 之前，请先阅读下方的删除范围。

## 配置与隐私

- **存储**　默认位置为当前 profile 的 `mind-mem/memory.sqlite`，也可配置 `dbPath`。单人 headless 按系统用户、profile、工作区和角色隔离。Web 与 RPC 缺少稳定身份时默认按会话隔离。
- **模型**　插件沿用 DSH 的模型。模型端可能收到获准使用的证据，启用向量检索后向量端也会收到查询及可见候选。要让处理全程留在本机，请将模型与向量服务都指向本机。
- **删除**　`记忆删除 排练室` 会删除该字段及从同一条原话提取的其他字段。独立来源的其他字段仍可使用。为防止从旧对话里再次找出已删除的信息，**按键删除也会清空当前用户、当前角色截至删除时的全部对话引文和经历**，包括其他话题。用 `记忆删除 全部` 清除该范围的全部记忆。DSH 聊天记录、已发送的提示与独立备份需分别管理。[备份、删除检查点和校验恢复](../OPERATIONS.md)

### 启用中文语义检索和原话回查

随包的 [中文配置](../chinese-local.patch.yml) 需要兼容 OpenAI embeddings 的向量服务。若已有端点，修改 `semantic.url` 和 `semantic.model`，在写入和提问时都加载同一配置。此预设开启 `extractiveRecall`，遇到明确拒答时可能调用同一模型再读一次原话。端点凭据可通过 `semantic.apiKeyEnv` 指向的环境变量提供。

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

在单人专用环境开启 `captureEpisodes: conversation` 后，每个范围默认最多保留 512 条合格原话，最长 365 天。可用 `observationLimit` 和 `observationDays` 调整。关闭 `semantic.observationSearch` 可停用原话向量检索。[可选的本地重排配置](../chinese-rerank.patch.yml) 还需要 19874 端口的重排服务。

### 让单人 Web profile 跨会话共用记忆

只在单人专用的 `cordis.patch.yml` 中设置固定身份。多人复用同一个 `userId` 会共享记忆。

```yaml
- id: dsh-mind-mem-plugin
  config:
    userId: personal
    roleId: assistant
    reasoner: true
```

`reasoner` 默认开启，`mind` 默认跟随它。两者都设为 `false` 可以关闭辅助模型调用。未配置向量服务时，仍可使用本地词项检索和直接属性查询。

## 中文示例

下面的示例需要配置 DSH 回答模型，并先按[配置与隐私](#配置与隐私)启动嵌入服务。示例会保存符合条件的对话原文，请在个人专用的测试环境里使用。

### 试试跨会话计算

按[配置与隐私](#配置与隐私)启动本机中文向量服务。在同一个新测试工作区运行三次，每条命令都会启动独立会话。

```powershell
dsh headless --patch ./chinese-local.patch.yml "我寄存行李的时候，手机上显示的是14:08。"
dsh headless --patch ./chinese-local.patch.yml "我取回行李时看了下时间，已经是16:53了。"
dsh headless --patch ./chinese-local.patch.yml "行李从寄存到取回一共用了多少分钟？"
```

[已验证的示例](../bench/desktop-core-validation/rc44-elapsed.json)中，结果是 **165 分钟**。实际回答受模型与配置影响。两次记录都要能对应同一件物品。后面再补充“时间记错了”，旧算式就会失效。没有明确的次日标记时，插件不会自动把较早的结束时刻算到第二天。

### 导入一段有署名的对话

[中文本地预设](../chinese-local.patch.yml) 使用本机 19872 端口的向量服务。[配置与隐私](#配置与隐私) 里有启动方法。先在单人私聊中明确导入，再到同一工作区的新会话提问。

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

**自动收录**　启用 `captureEpisodes: conversation` 后，单人私聊里一次发来的纯文本对话也可能作为带署名的整段引文保存。至少需要两个可识别的发言者、有人在另一人之后再次发言，并包含对话语气。引文只供原文检索，发言不会写成你的个人属性。使用[中文本地预设](../chinese-local.patch.yml)会开启这项收录。若希望关闭对话原文收录，请移除配置中的 `captureEpisodes: conversation`。
