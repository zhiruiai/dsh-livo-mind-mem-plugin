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

![在两个工作目录中执行 /mindmem get test，web 返回 pnpm test，api 返回 pytest -q。](mindmem-dsh-demo.gif)

动图按顺序回放了 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 6 次独立启动。使用同一个本地用户和记忆库，每次只执行一条原生命令，模型请求为 0。这里的 `test` 是自定义字段，查询只返回保存的文字，不会执行测试。[查看静态对照图](workspaces.svg)

### 用中文管理约定

在已配置回答模型的同一工作区，可以在普通会话中逐条发送以下中文指令。每一行独占一条消息。

```text
记忆设置 测试命令=npm test
记忆设置 测试命令=pnpm test
记忆查询 测试命令
```

如需直接查看存储结果，请在同一个 headless profile 和工作目录中使用 `dsh headless --patch ./headless-admin.patch.yml "/mindmem get 测试命令"`。这条命令不调用模型。补丁路径相对于仓库根目录，若在其他目录运行，请使用补丁的绝对路径。使用 `/mindmem forget 测试命令` 之前，请先阅读下方的删除范围。

### 试用流程记忆

当前源码候选版支持在个人工作区保存步骤（L4），并根据你报告的运行结果试用和采纳改进（L5）。这两个名称描述插件的功能分工。系统不会自行执行步骤，也不会把流程写进普通聊天的模型提示。

在单人 profile 的插件配置中加入 `workflows: true`。默认关闭。先用独立测试库体验，第一次保存时会在同一个 SQLite 库中新增 `mem_workflows` 表。**启用前请备份。** 旧版插件无法打开带有这张表的加密库，关闭开关也会保留表结构。已执行删除操作时，请保留最新的删除检查点，避免恢复已删除的记录。

```yaml
- id: dsh-mind-mem-plugin
  config:
    workflows: true
```

在支持原生命令的 DSH 私聊中逐行发送。使用 headless 时，请同时加载随包的 `headless-admin.patch.yml`，并保持相同用户、工作区和角色。

```text
/mindmem flow set 发布 = 测试 > 打包 > 上线
/mindmem flow start 发布
```

假设这一次在第 2 步打包时发现版本号不对。把下面的 `<运行号>` 替换成刚才返回的 16 位运行号。提示只用于这套流程，建议由你提供。

```text
/mindmem flow fail 发布 <运行号> 2 = 先核对版本
/mindmem flow start 发布
```

再次启动时，第 2 步会显示失败次数和试用建议。每完成一次，使用当次运行号发送 `/mindmem flow pass 发布 <运行号>`。再启动并成功完成一次后，发送 `/mindmem flow accept 发布` 才会把建议保存为常规检查项。两次成功都来自你的反馈，插件无法验证外部工作是否真的完成。

- **中断或失败**　重复启动会返回同一运行号。`flow cancel 发布 <运行号>` 取消本轮，不计入结果。任何失败都会清零连续成功次数。提供新建议会替换正在试用的建议。
- **查看与撤回**　用 `flow list` 列出名称，`flow show 发布` 查看流程。结束本轮后，`flow undo 发布` 会先撤回试用建议，没有试用建议时恢复上一次采纳前的检查项。以上简写均需加 `/mindmem ` 前缀。
- **范围与删除**　每个身份和角色在当前工作区最多保存 64 套流程，每套 2 至 12 步，保留最近 12 次结果和 8 次采纳的撤回记录。避免写入密钥或个人信息。`/mindmem forget 发布` 只针对普通记忆字段，删除流程请用 `/mindmem flow forget 发布`。关闭开关会保留数据，`/mindmem forget all` 即使在关闭后也会清除当前范围的流程。

## 配置与隐私

**默认使用明文 SQLite。** Windows x64 和 [Linux x64 候选构建](linux-encryption.md)支持本机加密和可选的后量子密钥保护。请先阅读[启用、迁移与恢复](privacy-encryption.md)及[交付包的 DSH 和大库实测](encryption-results.md)。正式版 v1.0.0 没有该选项，修改配置不会转换已有数据库。

- **存储**　默认位置为当前 profile 的 `mind-mem/memory.sqlite`，也可配置 `dbPath`。单人 headless 按系统用户、profile、工作区和角色隔离。Web 与 RPC 缺少稳定身份时默认按会话隔离。
- **模型**　插件沿用 DSH 的模型。模型端可能收到获准使用的证据，启用向量检索后向量端也会收到查询及可见候选。要让处理全程留在本机，请将模型与向量服务都指向本机。
- **删除**　`记忆删除 排练室` 会删除该字段及从同一条原话提取的其他字段。独立来源的其他字段仍可使用。为防止从旧对话里再次找出已删除的信息，**默认情况下，按键删除也会清空当前用户、当前角色截至删除时的全部对话引文和经历**，包括其他话题。用 `记忆删除 全部` 清除该范围的全部记忆。DSH 聊天记录、已发送的提示与独立备份需分别管理。[备份、删除检查点和校验恢复](../OPERATIONS.md)

### 保留无关字段的原话

**仅适用于源码候选版 `1.1.0-rc.17`。** 正式版 `1.0.0` 仍按上面的默认范围清除引文。需要保留彼此独立的个人资料原话时，在单人专用配置的插件 `config` 下合并以下两项。启用对话留存会将符合条件的对话原文写入本机，请先确认适合当前使用环境。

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

#### 重启后复用文档向量

在上述中文预设的 `config.semantic` 下加一行即可开启。保留已有端点和模型设置。

```yaml
semantic:
  url: http://127.0.0.1:19872/v1/embeddings
  model: bge-small-zh-v1.5
  persistObservations: true
```

默认关闭。首次检索按需计算，正常退出时批量写入同一个 SQLite 库。后续进程仅需为新问题和未命中的文档计算向量。向量服务仍须可用。写锁冲突、异常退出或其他进程改动数据库可能让本轮结果无法保存，下次读取时会重新计算。

- 索引独立保存每条原话的文档向量，不存查询向量或临时摘录。它沿用所在库的加密设置。未启用数据库加密时，向量也以明文存放，请按原话同等保护。
- 每次读取先检查当前用户、访问范围和有效期。原话从数据库删除时，对应向量随之删除。插件的备份和迁移副本省略可重建的索引。
- 省略此项会停止使用索引。若要清空整个共享库的索引表，请先关闭其他实例，显式设置 `persistObservations: false` 并重启一次。回退到不认识该表的旧版前也需要这样做。原话不受影响。
- 模型、端点或授权发生变化会改变缓存标识。若服务端原地更换同名、同维度模型，请先清空索引再重新开启。

### 让单人 Web profile 跨会话共用记忆

只在单人专用的 `cordis.patch.yml` 中设置固定身份。多人复用同一个 `userId` 会共享记忆。

```yaml
- id: dsh-mind-mem-plugin
  config:
    userId: personal
    roleId: assistant
    reasoner: true
```

`reasoner` 默认开启，`mind` 默认跟随它。未配置向量服务时，仍可使用本地词项检索和直接属性查询。

### 在中文私聊中复核跨记录线索

如果经常要从几次对话中找到同一个人、地点或物品，可以在个人测试 profile 的插件 `config` 下试用以下设置。保留现有的数据库路径和向量服务配置。

```yaml
captureEpisodes: conversation
mind: true
reasoner: true
evidenceSelector: adaptive
extractiveRecall: false
```

这会保存符合条件的私聊原文。宿主模型可能收到问题、最近的发言和候选记忆。使用远端模型时，这些数据会发给对应服务。要将数据留在设备上，请使用本地模型和本地向量服务。

假设先说「义卖的收银员借了把伞给我」，后来又说「义卖收银的是我的壁球教练」和「我的壁球教练叫贺遥」。新会话问「义卖那天借的伞该还给谁」，选择器可一次选出这三条原话，供回答模型核对。一次选证最多选四项。一个状态可以关联多条原话。普通中文记忆提示仍限制在 240 个字符内。

遇到已经确认的个人属性或本地能够完整核算的记录，插件可以直接提供依据。遇到人物或物品混淆，插件可以请模型在已经可读的几条原话中排除干扰项。复核期间删除记忆会让旧结果失效。模型筛选会增加延迟和输入用量，选择器给出的编号不会被写入个人资料。

例如，问「扣掉休息，实际行驶了多久」时，出发和到达记录只能说明总时长。自适应模式可以结合问题和这两条原话，在本地向量索引中再找途中停留的记录。宿主模型从原话中选出本轮必需的条件，插件核实来源后才交给回答模型。缺失的记录仍可能找不到。

这次补查要求本人私聊、没有近期对话影响指代、可读历史超过 12 条，并使用本机回环地址的向量服务。自定义重排或证据分数阈值会关闭补查。补查最多增加一次选证请求，候选可以包含初次检索以外的原话。只希望在本地筛选时，请使用下节配置。

#### 沿编号、物品和人物找回进度

在上面的自适应配置中，将 `reasoner` 设为 `false`。在本人私聊中逐条发送下面三句话，然后新开会话提问。

1. 青禾项目的汇总任务编号是 FX-21。
2. FX-21 生成了文件 B6，报告版本为 v4。
3. 服务台已接受 B6，尚无收件人签收凭据。

新开会话问「青禾项目的报告是哪一版，能确认签收了吗？」时，插件可以沿 FX-21 和 B6 找回三条原话。即使另一个任务的同名文件已签收，这份报告仍只能确认到服务台接收。

插件在本机匹配完整编号，区分 B6 和 B60。编号关联支持三到四条按时间相连的记录，每个连接编号须恰好出现在两条可读原话中。问「我那辆银色折叠车运到哪里了」时，插件也能从「我把银色折叠车托运了」找到登记号，再沿运单追到最近的物流记录。同款物品仍需要原话能区分归属。

没有编号时，三条记录里的成对线索也能串起来。例如，第一条说联欢会的领队和副手分别是谁，第二条说两人抽到了什么图案，第三条说每种图案可以领哪种盆栽。问「我们组的领队领到了哪种盆栽」时，插件会用两个人名和两种图案交叉核对。仅仅重复活动名称不足以串起这三条记录。

描述和编号还可以混用。例如，两幅画先按画面图案贴上标签，再分别装箱，最后一条只写了每箱使用的画框。插件最多沿四条原话找回这段记录，保留两幅画各自的线索，交给模型判断哪一幅是你的。出现同样有力的两条路径时，插件会放弃这次匹配。

提问点名旧编号时，插件还能用一组外观特征衔接一次换标。例如，背包吊牌掉了，登记簿留下「侧袋缝了两粒纽扣」，之后的记录写着「侧袋缝着两颗纽扣的包重新登记为 W94」。相同位置和数量可以帮助找到新编号。仅靠一个相似的词不足以认定是同一件物品。

这些关联都要求本人私聊、没有近期对话干扰，且没有自定义重排、最低分数或候选条数。关联分叉、原话更正或撤回可能使插件放弃这条路径。匹配成功时无需额外调用模型选证。最终回答仍由你配置的模型生成，相关原话可能发往该服务。

要恢复原来的选证行为，将 `evidenceSelector` 改回 `true` 或删除这一项。若原来没有开启对话留存，还应移除 `captureEpisodes`。停止采集不会删除已经保存的历史。

### 保留跨记忆检索，减少模型调用

在个人桌面端，若想让语言模型只负责最终回答，可以在已有的插件 `config` 下合并以下四项。保留现有的 `semantic` 和采集配置。

```yaml
mind: true
reasoner: false
evidenceSelector: false
extractiveRecall: false
```

`evidenceSelector` 默认开启。设为 `false` 后，插件仍会在可读原话中查找中间线索，但不再把候选列表发给语言模型筛选。遇到需要模型辨别的模糊问题，可用线索可能变少。`reasoner` 控制规划，`extractiveRecall` 控制拒答后重读，两者与候选筛选独立。向量检索、外部重排和最终回答仍使用各自配置的服务。如果数据必须留在本机，请同时使用本地端点。

## 中文示例

下面的示例需要配置 DSH 回答模型，并先按[配置与隐私](#配置与隐私)启动嵌入服务。示例会保存符合条件的对话原文，请在个人专用的测试环境里使用。

### 试试跨会话计算

在个人私聊配置中开启 `captureEpisodes: conversation` 后，可以在不同会话里依次说「我原来有八十张彩纸」和「我给十二名学生每人发了三张彩纸」。再开一个会话问「我的彩纸还剩多少张？」插件可以给回答模型提供完整原话和算式 `80 − 12 × 3 = 44张`。

如果模型只回答「不知道」，插件可以在本机复查原话，补答按人发放后的库存、根据开场时间和路程倒推的出发时刻，以及有明确星期、路线和停留时长的连续行程。例如，周日 23:10 出发，走 35 分钟到山顶，再休息 45 分钟开始返程，返程时间就是**周一 00:30**。模型已经给出结论、明确提出疑问或宿主要求 JSON 格式时，仍以原答为准。相关记录不完整、存在其他变动或在生成期间被撤回时，插件会放弃补答。这个检查不另调模型，关闭 `extractiveRecall` 后仍可用。

当三条完整记录能相互核对时，插件还可以在本机为模型列出算式，不增加模型调用。例如，有 101 厘米红绳，做三个书袋，每个需要 0.29 米。插件先按厘米扣除用量，再按提问单位显示剩余的 **0.14 米**。其他例子包括扣除休息后的平均配速、扣除广告后的正片时长和退还押金后的均摊费用。单位不兼容、押金未确认全额退回或均摊金额不能精确到分时，插件会跳过对应的算式。这些提示的最终回答仍由模型给出。

排队和连续作业的算法不同。排到第六位开始活动，前面只有五个间隔。依次完成六件物品，只有明确一次处理一件且立即换下一件时，才能把单件时长乘六。遇到同一时间段有两种耗时、换件前要等待或多台设备并行时，插件会跳过这项计算。

回答生成期间，如当前提问恰好触发了后台主题整理，插件会为需要复核证据的回答保留原记录，把整理留到后续写入。用户更正、撤回或删除记录仍会立即使旧的补答失效。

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
