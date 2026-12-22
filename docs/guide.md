# 在 DeepSeek Harness 中使用 MindMem

[返回首页](../README.md) · [部署、备份与恢复](../OPERATIONS.md) · [问题反馈](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)

## 选择安装方式

从插件索引安装最方便。想先试用，可以[在临时环境中验证](#在临时环境中试用)，不影响已有的 DSH 配置。示例命令中的相对路径均以仓库根目录为准。

### 从插件索引安装

在 DSH 的「插件」中启用「自定义插件索引」，在「发现」页添加以下地址，搜索 **MindMem**。请核对作者 `zhiruiai`、源码和版本。这个索引由作者维护。

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

[社区目录](https://deepseekplugin.org/plugins/submitted?slug=zhiruiai-2f-dsh-2d-livo-2d-mind-2d-mem-2d-plugin) · [DSH 索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

### 从正式版安装

在 [v1.0.0 发布页](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0)下载 `dsh-mind-mem-plugin-1.0.0.tgz` 和同名的 `.sha256` 文件。需要随包验收脚本和测试记录时，可直接下载 `MindMem-v1.0.0-deploy.zip`，其中包含同一份插件包。对照发布页核验下载文件的 SHA-256。升级前请[备份本地记忆](../OPERATIONS.md)。

在插件包所在目录运行下列命令。PowerShell 示例会在校验失败时中止。安装会修改所选 profile，Web 用户请将 `headless` 改成 `web`。请保留安装文件。

```powershell
$file = (Resolve-Path './dsh-mind-mem-plugin-1.0.0.tgz').Path
$expected = ((Get-Content -Raw -LiteralPath "$file.sha256") -split '\s+')[0]
if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) { throw 'SHA-256 mismatch' }
dsh.cmd plugin --profile headless add "file:$file"
```

```bash
file=dsh-mind-mem-plugin-1.0.0.tgz
shasum -a 256 -c "$file.sha256" && dsh plugin --profile headless add "file:$PWD/$file"
```

### 在临时环境中试用

准备好 Node.js 24、Git、DSH 和 pnpm，在新终端中选择一组命令。仓库已包含编译产物，每次读写都会启动新的 DSH 进程。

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

关闭终端会结束当前配置选择，临时目录仍在。日常使用请换成持久配置，链接安装时需保留源码目录。[打包安装](#从源码打包) · [部署与恢复](../OPERATIONS.md)

### 从源码打包

新克隆的仓库包含已经编译好的 `lib/`。在没有修改源代码的情况下，以下 PowerShell 命令可直接打包，再安装到当前 `DSH_HOME` 的 headless profile。安装会修改所选 profile，使用前请确认环境。若修改过 TypeScript，先运行 `npm ci --ignore-scripts` 和 `npm run build`。

```powershell
$packageFile = npm.cmd pack --ignore-scripts --silent
dsh.cmd plugin --profile headless add "file:$((Resolve-Path $packageFile).Path)"
```

Web 使用 `--profile web`。链接安装时要保留仓库路径，更新后重新构建并重启 DSH。文件安装时也请保留包管理器使用的文件路径。插件运行在宿主内，使用 ES modules、Cordis 和 `node:sqlite`。

## 日常使用

### 给不同项目保存各自的测试命令

**这个项目怎么跑测试？** 换到两个都有记录的工作目录，分别查询同一个字段。`web/` 刚从 `npm test` 改用 `pnpm test`，`api/` 还在用 `pytest -q`。

![在两个工作目录中执行 /mindmem get test，web 返回 pnpm test，api 返回 pytest -q。](workspaces.svg)

上图是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 独立进程的实测结果。这里的 `test` 是自定义字段，查询只返回保存的文字，不会执行测试。

### 用中文管理约定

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
- **删除**　`记忆删除 排练室` 会删除该字段及从同一条原话提取的其他字段。独立来源的其他字段仍可使用。为防止从旧对话里再次找出已删除的信息，**默认情况下，按键删除也会清空当前用户、当前角色截至删除时的全部对话引文和经历**，包括其他话题。用 `记忆删除 全部` 清除该范围的全部记忆。DSH 聊天记录、已发送的提示与独立备份需分别管理。[备份、删除检查点和校验恢复](../OPERATIONS.md)

### 保留无关字段的原话

**仅适用于源码候选版 `1.1.0-rc.12`。** 正式版 `1.0.0` 仍按上面的默认范围清除引文。需要保留彼此独立的个人资料原话时，在单人专用配置的插件 `config` 下合并以下两项。启用对话留存会将符合条件的对话原文写入本机，请先确认适合当前使用环境。

```yaml
captureEpisodes: conversation
retainIndependentQuotes: true
```

分别说「我的昵称是阿春。」和「我的时区是上海。」后，删除昵称可以保留第二句原话。前提是两句都保留了完整来源，且分别只对应一个可识别的字段。可区分的三组字段为姓名与昵称、所在地与时区及语言、编辑器。只保留跨组且没有键值重叠的合格引文。

同一来源包含多个字段、待删字段缺失、原话过期或历史来源无法核实时仍按原范围清除。自由叙述、多人对话和经历不在保留范围内。`/mindmem forget all` 始终清空当前身份和角色的全部记忆。该选项仅影响原话保留，不能识别自由文本中所有同义表达，也不改变独立字段的删除规则。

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
