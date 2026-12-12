# DSH Livo Mind Mem

DeepSeek Harness 的长期记忆插件。它把用户明确表达的事实和约定保存到本地 SQLite。下一次开口时，插件可以沿着状态找回原话，让助手直接回答事实、悄悄兑现约定，或在证据冲突时询问用户。在单人 headless 环境下，同一工作区的不同会话可以直接接续。

插件在 DeepSeek Harness 上独立实现，包名为 `dsh-mind-mem-plugin`。设计借鉴了 Zhicheng Jia 等人的 MindMem 论文，作者署名单位包括快看世界 Livo 团队。插件在记录“谁说过什么”时保留原话出处，回答前结合当前问题与状态查回证据。比如先说“我叫沈砚，顾遥是我的校对搭档”，换个会话再问“顾遥是谁的搭档”，助手可以沿着这条关系答“沈砚”。[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [MindMem 论文](https://arxiv.org/abs/2611.16223) · [Livo 作者仓库](https://github.com/jiazhicheng7-ctrl/MindMem)

## 中文记忆的实测表现

RC14 修复了同一条消息里把别人的更正记到用户名下的问题。真实 DSH 中先说“我的座位是东排。她的座位不是南排，而是北排”，新会话能查到自己的座位是东排。用户随后更正自己的座位，也能读到新值。在新编的 8 道中文桌面对话题上，RC14 的真实 DSH 原生回答为 4/8，RC13 和 Mem0 OSS 3.3.1 各为 2/8；把证据量和回答入口统一后，三者均为 2/8。[新题逐项对照](bench/desktop-core-v1/README.md) · [归属和更正实测](bench/desktop-core-validation/owner-correction.json)

同样给本地 Qwen 每题最多两条引文，第十轮 96 场中文短对话里，RC13 答对 **76 场**，Mem0 OSS 3.3.1 默认自动抽取答对 **66 场**，Mem0 原文检索答对 **70 场**。排除提前公布宿主参照的 8 题，剩余 88 题的结果为 **69、61、64**。换成 `sodu-prd-medium` 阅读预选的 24 场，RC13 答对 **20 场**，Mem0 原文检索答对 **21 场**。这些结果测量中文短对话，其他记忆任务可分别查看 CMRC、PerLTQA、LoCoMo 和 LongMemEval 的对应版本报告。[第十轮方法和成绩](bench/c3-holdout-v10/README.md) · [配对区间和真实 DSH 实测](BENCHMARKS.md)

实际使用时，两个人可以对同一件事给出不同答案。先记下「迟月：蓝湾展的入口设在旧货栈二层」和「关桐：蓝湾展的入口在西码头」，另记几条日常笔记，再问「迟月当时说蓝湾展的入口在哪里？」。RC10 在真实 DeepSeek Harness 中只引用迟月给出的地点。迟月撤回刚才的说法后再问，助手回答「不知道」。[九轮输入、原始回复与引文](bench/c3-holdout-v9/host-notebook-rc10-sodu.json)

在真实 DeepSeek Harness 中先说「我叫纪栀，我的职业是花艺师。我的同事薛淮是一名钟表修复师。」换个会话再分别问两人的职业，RC9 能区分这两项工作。将姓名对换后仍然答对。问一位从未提及的人，或执行删除再问，助手会答「不知道」。[真实用户输入和逐轮答复](bench/perltqa-rc8/host-controls-rc9-dsh5.json)

在启用私聊原话留存时，RC5 可以按说话人找回最近的发言。例如先记录「简宁：刻版纸只剩最后两张了」和「许桐：难道刻版纸还能等到明天再买吗？」，再问「许桐刚才说了什么？」，可以查到许桐的原问句。RC5 还会在写入本地记忆前比对 DSH 正式提交的文本，丢弃与提交内容不符的待写入事实。

RC9 在 CMRC 的 363 道中文资料题里有 **303 道**把正确原句放进前两条，Mem0 原文模式为 **287 道**。在 96 道资料问答中，两者分别有 **57 道和 55 道**与参考答案精确匹配。[测试配置、逐题结果与成对比较](bench/cmrc-holdout-v7/README.md)

使用 PerLTQA 的 16 位留出人物，0.11.2 在 **617 道题中有 580 道把正确原话排在第一**，Mem0 OSS 3.3.1 原文模式为 **541 道**。双方使用相同的本地模型和证据预算。128 道独立盲评问答中，插件答对 **108 道**，Mem0 答对 **105 道**。检索提升更明确，问答准确率差的 95% 区间仍包含零。英文 LoCoMo 的 80 题问答和中文情境行动回归中，Mem0 得分更高。[评测方法、范围和完整对照](BENCHMARKS.md)

当前开发分支为 **0.13.0-rc.14**，下方 Release 安装命令指向已发布的 RC13，使用 TypeScript 开发，编译为 Node.js 原生 ES modules。上面的 617 道 PerLTQA 成绩来自 **0.11.2** 封存包。[MIT 许可证](LICENSE)

在启用了私有对话记忆的会话中，候选版支持用两条可核对的原话回答中文人物关系，例如从“林澄的导师是季岚”和“简禾是季岚的助理”回答“林澄的导师的助理是谁”。英文查询可沿着具名提问定位紧接其后的回应。关系冲突或来源被撤销时，插件会重新检查可见证据。

0.13.0-rc.3 可以把带说话人的中文提问和紧随其后的回答一起找回。在混有其他笔记的历史里，按人物和话题定位到唯一的一段对话，能还原“等退潮再开工”中的“开工”指哪项工程。署名发言保留为原话，用户本人的姓名和偏好继续由本人陈述确定。检索较长的中文资料时，除语义相似度外，插件也考虑资料库中较少见的字词、提问所需的答案形式和相邻原句。

开启 `chinese-local.patch.yml` 后，可以分三次输入下面的内容。前两条署名原话保存到本地，第三条可以在同工作区的新会话里询问。0.13.0-rc.4 在核实单条发言已经写入后，可以把小模型的空泛弃答改为「已记下」。用 `/mindmem forget all` 可清除此身份在当前范围内的记忆。

RC6 的中文配置启用 `speakerWriteReceipts: true`。在私聊中单独发送「姓名：原话」形式的简短单句，插件核实原文已写入后会直接回答「已记下。」。即使被记录的人说的是一个问题，也可以逐字录入。直接对助手提问仍由当前会话回答。包含多个分句、引语或附件的消息沿用原有处理方式。在自定义配置中省略此选项，署名发言的回复继续交给模型。

```text
周岚：船票改签要到哪个窗口办理？
宋平：得去南楼二层的青禾窗口办理。
周岚问船票改签时，宋平让她去哪个窗口？
```

还可以接着问「宋平刚才说了什么？」和「周岚刚才说了什么？」。前者应复述宋平给的地点，后者应复述周岚的原问句。本地中文 BGE 在 19872 端口、Qwen 的 OpenAI 兼容服务在 19942 端口运行时，可执行 `node scripts/chinese-dialogue-smoke.mjs dist/dsh-mind-mem-plugin-0.13.0-rc.6.tgz` 复现。脚本创建临时 DSH profile，每个回合启动新进程，最后清理临时数据。[RC5 评测与复现记录](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/blob/main/BENCHMARKS.md)

## 安装和使用

插件已收录在 DeepseekPlugin 社区目录。若想在 DSH 的图形界面安装，先在「插件」中开启实验功能「自定义插件索引」，然后在「发现」页添加下方的作者索引地址。搜索 `MindMem`，打开插件卡片后即可核对版本和 Git 提交并安装。[社区目录中的插件](https://deepseekplugin.org/plugins/submitted?slug=zhiruiai-2f-dsh-2d-livo-2d-mind-2d-mem-2d-plugin) · [DSH 插件索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md)

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

已验证的组合为 DeepSeek Harness CLI `0.2.2-rc.1`、`0.2.2-rc.5` 和 Node.js `24.18.0`。运行包使用原生 ES modules、Cordis 和 `node:sqlite`，没有额外 npm 运行依赖。自然语言推理沿用当前 DSH 会话的 provider 和 model。首次使用 DSH 的用户需先在宿主配置一个可用模型。[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)

下面的命令将 RC13 预编译包装进 DSH 的 headless profile，再打印配置供核对。配置中应出现 `id: dsh-mind-mem-plugin`。[RC13 安装包和 SHA-256 校验文件](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v0.13.0-rc.13)

```sh
dsh plugin --profile headless add "https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/download/v0.13.0-rc.13/dsh-mind-mem-plugin-0.13.0-rc.13.tgz"
dsh headless --dump-config
```

在源码仓库根目录安装开发依赖并编译，再将目录链接进 headless profile。若要装进 Web，改用 `--profile web`。修改 TypeScript 后需重新编译并重启 DSH 进程。

```powershell
npm ci
npm run build
dsh plugin --profile headless add "link:$((Get-Location).Path)"
dsh headless --dump-config | Select-String dsh-mind-mem-plugin
```

也可以在装好开发依赖的仓库中运行 `npm pack`。打包时会自动编译。将生成的 `.tgz` 复制到另一台安装了 DSH 的机器即可安装，目标机器只需 Node.js 和 DSH。

```powershell
npm pack
dsh plugin --profile headless add "file:./dsh-mind-mem-plugin-0.13.0-rc.13.tgz"
```

使用 SODU 网关时，在启动 DSH 的终端设置 `SODU_BASE_URL`（含 `/v1` 的地址）、`SODU_API_KEY` 和 `SODU_MODEL`（例如 `sodu-prd-medium`）。省略模型名时沿用 `sodu-prd-large`。运行 `dsh headless --patch ./sodu.patch.yml --patch ./chinese-local.patch.yml "谁是我的校对搭档？"` 即可使用。评测脚本的 `--sodu` 参数会把九轮虚构对话交给所选网关，默认使用本地读者。[SODU 配置示例](sodu.patch.yml)

0.11 在可见原话中核对中文关系的方向。例如“顾遥是我的校对搭档”可以帮助回答“谁是我的校对搭档”。英文长历史的检索结合词项匹配、向量相似度和同一说话人的相邻记录。写入新的发言后，仍可见且内容相同的记录可以复用已有向量。

想试中文关系记忆，可在仓库目录启用随包的中文配置，用同一个工作区先后启动两个会话。第一个会话写下“我叫沈砚，顾遥是我的校对搭档。”，第二个会话问“谁是沈砚的校对搭档？”。中文向量配置默认指向本机 19872 端口。如果使用其他向量服务，按下文修改 `semantic.url` 和 `semantic.model`。

```powershell
dsh headless --patch ./chinese-local.patch.yml "我叫沈砚，顾遥是我的校对搭档。"
dsh headless --patch ./chinese-local.patch.yml "谁是沈砚的校对搭档？"
```

0.7.0 优化了中文个人历史问题的检索，支持含普通 ISO 日期的自述与多段第一人称笔记。单机部署提供操作耗时和失败事件、SQLite 在线快照、删除检查点及校验恢复。恢复前需确认掌握全部已确认删除的最新检查点。[运维手册](OPERATIONS.md)

从 0.7.1 起，单条 `记忆删除 <键>` 或 `memory forget <key>` 的回执直接引用本地事务的提交结果。没有匹配记录、重复投递和本次实际删除了记录会得到不同回执。

0.8.0 能从一小段说明后的明确约定中识别带引号的触发语。例如用户说“翻开草稿要慢一点。下次我说「折角朝上」，你就问我哪一段最想重读”，之后直接说“折角朝上”，插件会兑现约定。转述他人的话或讨论这几个字时，仍需区分说话人与当前意图。

对有明确标题、正文和起止时间的个人记录，检索使用内容和起止区间，回答依据仍指向原文。打开旧数据库时，会识别早期从日历标题误提取出的字段，避免把另一条独立日程误当作已被更正。用户通过管理命令设置的同名字段可以继续查询。

0.9.0 把用户亲自约定的口头提示语与要说的话一起保存。个人日历里的“那天上午”一类问题，可以先找到有出处的事件日期，再查同一人的目标记录。对于明确标出的标题、文件名或关键词清单，插件可从原文直接回答。两份相关记录给出不同值时，这条直接答复路径会退出。

0.10.0 在启用中文向量检索时，可以用用户换一种说法描述的场景找回亲自订下的约定。选中前核对双方身份、主题词和场景原文，执行两步提醒时保留约定次序。查询日常分工或不同颜色对应的用途时，助手优先读取与问题相符的原句。询问费用变更前的数值时，会核对原价所属的条件和时间。

“只有我在当次聊天重新同意才可查看”会作为长期有效的限制保存，读取时一起核对资料和接收方。用户指定“找不到就只说不知道”时，插件可以在全新会话中直接按要求回复。有附件或已有对话线索时会继续交给当前读者判断。

0.10.1 保留了早期版本对“当我说某句话，请提醒我……”的精确匹配。用户再次说出原句时直接按约定回应，已升级的本地数据库也会核对原始出处。

回答模型沿用当前 DSH profile 的 provider 和 model；使用自定义 OpenAI 兼容服务时，在 Harness 的 provider 配置中设置端点、模型名和用于认证的环境变量。

在同一个工作目录依次运行以下命令。每条命令都会启动一个新会话。

```powershell
dsh headless "记忆设置 发布窗口 = 周四上午"
dsh headless "我们之前约的发布窗口是什么时候？"
dsh headless "记忆设置 发布窗口 = 周五下午"
dsh headless "记忆查询 发布窗口"
dsh headless "记忆删除 发布窗口"
```

也可以直接说“以后每次我说准备发版，先提醒我看变更记录”，在下一次会话说“准备发版”。自然语言的结果依赖当前模型。指定键的设置、查询和删除无需额外的选择器推理。英文指令分别是 `memory set <key> = <value>`、`memory get <key>` 和 `memory forget <key>`。删除当前身份、工作区和角色下所有记忆可用 `memory forget all`。

**想逐字查看存储值时，使用原生管理命令。** 支持 DSH 斜杠命令的界面可直接输入 `/mindmem set 发布窗口 = 周四上午`、`/mindmem get 发布窗口` 或 `/mindmem forget 发布窗口`。这些命令通过 DSH 命令服务直接读写，不调用模型。在标准 headless profile 中，可以按以下方式为本次调用启用管理路由。

```powershell
dsh headless --patch ./headless-admin.patch.yml "/mindmem get 发布窗口"
```

在专用 headless profile 的 `cordis.patch.yml` 顶层列表中加入 `headless-admin.patch.yml` 的条目后，即可省略 `--patch`。路由只接管 `/mindmem`，普通任务继续交给安装的官方 headless runner。

## 论文怎样影响了实现

假设你说过“我难过时一般想自己待会儿”，后来又说“面试这几天我想有人陪我练”。今天你只说“有点紧张”。两个约定都有出处，适用的时候却不同。论文里的助手可以沿“正在准备面试”这个状态找回后一次谈话，问一句今天想不想练。它不会把“肯定是为面试紧张”写进你的档案。[Livo 论文第 3 节和附录 A、E](https://arxiv.org/html/2611.16223v4#S3)

0.5.0 在私聊原话留存模式下，每积累 10 条新可见记录可在后台用当前 DSH 模型从最近 20 条中提名共同主题。模型提议要有至少两个合法来源，主题须能在原话中核验。SQLite 保存来源编号和主题所在的位置。更正、到期、删除后，在线取用要重新通过验证。前台还可直接从可见陈述和改口中归纳事实、偏好或目标。后台任务未完成或独立 headless 进程提前退出时，下次符合条件的提交可重试。

中文在线选择器同时看最近对话、可回溯的状态和原话候选。私聊原话采用中文词项与可选向量的混合排序。状态可带入向量检索未排到的来源。明确字段可直读，其他选择沿用当前会话模型。每次选取至多两份交给读者的来源，中文记忆提示默认最多 240 个 Unicode 字符。论文另训练了专用的 2B 选择器，并设有 40 个角色、用户和关系状态维度。本插件采用通用宿主模型，目前实现事实、偏好、目标和已有约定等状态；作者公开仓库列出了后续发布计划。[论文方法与消融](https://arxiv.org/html/2611.16223v4#S4.SS5) · [作者仓库](https://github.com/jiazhicheng7-ctrl/MindMem#release-plan)

Livo 的 MindMem 保存带出处的状态，在线结合当前意图选状态并回查原始经历。在作者的 MemReal-Bench 上，把正确往事直接交给生成器时，直接问答得分为 96.67%，情境运用只有 50.65%。这决定了插件的输出要同时回答“根据哪条记忆”和“这次该怎样用”。[论文 v4 第 3、4 节与附录 A](https://arxiv.org/html/2611.16223v4)

| 环节 | 本插件的实际行为 |
| --- | --- |
| 写入 | DSH 收到真实用户输入时提取有原话支持的状态。会话正式提交该消息才写入。每条状态有来源 ID、证据片段、适用条件、作用域和时间。追加更正保留历史，重复投递不重复写入。 |
| 找回 | 先约束工作区、角色、身份、受众和时点，再从当前有效状态中挑候选。Mind 可以按当前语义选中与问句没有共同词的状态。选中键必须回到库里重新验证、取证。 |
| 运用 | 事实回答可以使用有出处的细节。需要调整行为时，仅向回答模型传达应采用的行为。冲突可触发澄清，无合适证据时跳过。指引和本轮推测不写回长期记忆。 |
| 降级 | 辅助模型不可用、超时或输出不合规时，回到本地中英文规则与词项检索。新近的明确要求优先。改写、反讽和隐含需求的质量仍取决于实际测试。 |

0.5.1 修正了一次真实宿主误触发。用户在聊天里讲述一件刚发生的事，在线模型偶尔把它判断成查事实。现在纯陈述若被选为事实问答，插件会撤掉这次记忆注入；情境约定和话题接续仍可通过各自的决策使用。

0.6.0 对直接查事实和在对话中兑现约定使用不同的路径。私聊中有至少 12 条可见原话、且问题没有命中明确状态时，事实查询可取回两份证据。本地交叉编码器可对最多 12 份候选逐一判断与问题是否相关，再把原话交给回答模型。它适合近义问法和有多个相似事件的长历史。讨论约定时，选择器只需返回匹配的约定编号或零；对于明确触发的简单问句和邀请，插件可以直接对用户说出这句话。直接引用别人的触发语要重新核对是谁在说。

0.6.1 为已经提交到 SQLite 的中文事实和约定增加了写入回执。用户只陈述一件事、而模型仅回答“不知道”时，宿主可回复“已记下。”。这个回执绑定该用户话轮、会话和数据库修订，不包含记忆的私有内容。

0.6.2 也能确认含有“请问我……”这类将来约定的写入。随包的中文本地配置默认使用 BGE 向量和词项排序。交叉编码器可以作为可选配置启用。

0.6.3 支持核对一类中文原话。例如用户说“我的装帧题名是千帆卷！”，后来明确要逐字复述，只要该字段能唯一对应这条简短自述，插件就按写入记录核对整句话并保留感叹号。只能核实部分措辞时，答复会标明摘录。

用户直接表达、能无歧义解析的属性或约定优先写入。其余内容由选择器提取，有效的空提取表示放弃写入结构化状态。没有有效模型计划时，本地规则还可以保留短期的第一人称经历。每个身份与角色最多保留 24 条这类片段，30 天后不再可用。检索出来的经历保留其说话人和日期，只作为低置信度证词。

在单人专有环境中，设置 `captureEpisodes: conversation` 会为符合条件的用户发言单独保留原话。原话库按身份、角色和工作区隔离，默认最多 512 条、365 天。`observationLimit` 和 `observationDays` 可以缩小或扩大这两个上限。已有旧版数据库可直接打开，已经过期或从未保存的原话无法补建。按键遗忘也会清理截止点以前可能含有相同信息的未分类原话，可能同时移除其他历史片段。

## 作用域、配置和遗忘

### 中文事实和更正

例如，先说“我的排练室是西厢”，随后说“我的排练室改成东厢”。问“我现在的排练室是哪间？”时使用东厢，问“排练室改之前是哪间？”时使用西厢。即使换一个 headless 会话，只要身份、工作区和角色相同，两次写入仍然可查。没有点明属性的“不是西厢，是东厢”只在旧值能唯一定位时更新。

中文提问先查可见的状态和约定，也可按原话检索。回答模型看到适用的值、行为或候选引语。若从证据和问题能确定唯一的实体、属性和值，插件会整理成简短问答。流式回答结束时还可核对拒答、已知旧值和答错的编号。依据不足时交回宿主正常回答。此核验无需额外的模型调用。

0.4.0 还能记住明确撤回的许可、停止提醒的要求和有限的重新授权。比如先说“以后不要再分享我的试镜原片”，另一会话里问“试镜原片现在可以分享吗？”，插件会直接给出已记录的限制。之后说“只有我书面同意后，才可以把试镜原片分享给剧组”，同一问题会得到新的条件。条件只用于回答，实际分享仍由宿主处理。涉及已作废的门禁码或电话号码时，插件只保存能安全表达的限制；原始 DSH 聊天记录由宿主管理。

查询唯一、明确的个人字段，例如“我的标记色是什么？”，也能直接读出原值。复杂问题仍可使用宿主模型组织答案。

0.4.1 还会区分“有人询问能否这样做”和“当事人已经同意”。例如，检索到的原话只有“可以转发给剧团吗？”，再问是否仍有转发许可时，会请当事人确认。

默认数据库位于当前 profile 的 `mind-mem/memory.sqlite`。本地单人 headless 绑定操作系统用户、profile、工作区及角色。Web、RPC 等缺少稳定用户身份的入口默认按会话隔离。在**单用户专有**的 Web profile 中，可在该 profile 的 `cordis.patch.yml` 添加以下配置，开启同一工作区跨会话使用。多人共用同一个固定 `userId` 会共享这一份记忆。

```yaml
- id: dsh-mind-mem-plugin
  config:
    userId: personal
    roleId: assistant
    reasoner: true
```

`dbPath` 可指定其他 SQLite 路径。`reasoner` 控制原有读写规划器，默认开启。`mind` 默认跟随 `reasoner`，也能单独开启中文在线选择和私聊后台归纳。两个选项都设为 `false` 可关闭辅助模型调用。开启时，当前 DSH 模型会收到相应的可见证据。插件的删除操作作用于该库及同一原话派生的记录，旧事件重放也会被拦住。DSH 已有的聊天记录、已发出的提示和独立备份有各自的生命周期。

### 启用语义检索

如果已经部署兼容 OpenAI embeddings 协议的服务，可以在同一个配置项下启用它。下面是本轮中文对照使用的单人本地配置。端口应指向实际运行的 BGE 服务。省略 `semantic` 时仍可用本地词项检索和直接属性查询。

随包提供的 `chinese-local.patch.yml` 已包含下方配置。使用已部署的 OpenAI 兼容向量端点，并把 `url`、`model` 改为实际服务的值。仓库目录中可用 `dsh headless --patch ./chinese-local.patch.yml "我之前选的标记色是什么？"` 启用一次。写入和查询时都应加载这个配置。[中文 BGE 模型](https://huggingface.co/BAAI/bge-small-zh-v1.5)

也可以用源码仓库自带的 CPU 服务。在 `models/bge-small-zh-v1.5` 放入 `tokenizer.json` 和 `onnx/model_quantized.onnx`，将后者放在同级并命名为 `bge.onnx`，然后在单独终端执行以下命令。服务只监听本机。[量化模型文件](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/main) · [本地服务](bench/embeddings.mjs)

```powershell
npm --prefix bench ci --legacy-peer-deps
node bench/embeddings.mjs ./models/bge-small-zh-v1.5 19872
```

```yaml
- id: dsh-mind-mem-plugin
  config:
    captureEpisodes: conversation
    reasoner: false
    mind: true
    semantic:
      url: http://127.0.0.1:19872/v1/embeddings
      model: bge-small-zh-v1.5
```

需要试验交叉编码器时，改用同包的 `chinese-rerank.patch.yml`。它在上述配置基础上增加本机 `19874/v1/rerank` 端点。

向量服务接收当前查询和最多 64 个已通过权限筛选的候选状态，至多 32 个状态会进入选择器。启用单人原话检索后，向量服务还会分批编码该身份可见的原话；要全部留在本机，请使用本地 BGE 端点。`semantic.observationSearch: false` 关闭原话的向量检索，`semantic.apiKeyEnv` 指定端点认证所用的环境变量名。`minScore` 和 `minMargin` 控制结构化状态的向量后备阈值，默认分别为 0.75 和 0.05。

中文提问默认就可以在既有词语支持、候选间有足够差距时看到待核实的证据。可选的 `semantic.recallOnRequest: true` 还会对明确追问个人往事的请求检查相似度较低的候选。只有行为使用权限的约定只能用于调整回答，原话继续保留在本地。

## 从哪读代码

跟一次真实请求，可以从 [DSH 入口](src/harness/plugin.ts) 的 `agent/pre-step` 开始。插件先准备本轮的读取与写入。收到 `session/event` 确认用户消息已进入日志，才提交 SQLite 事务。下次提问时，检索层选出证据，回答层根据证据生成提示或核对模型输出。

| 目录 | 职责 |
| --- | --- |
| [src/harness](src/harness) | 连接 DSH 的会话事件、管理命令、写入回执和记忆提示 |
| [src/memory](src/memory) | SQLite 数据结构、读写与删除、状态归并、备份与恢复 |
| [src/retrieval](src/retrieval) | 选择状态、召回原话、向量检索与重排 |
| [src/language](src/language) | 解析中文事实、人物关系、约定及适用边界 |
| [src/answer](src/answer) | 整理证据，生成或核对有出处的回答 |

自动化测试在 `test/`，真实宿主验收在 `scripts/`，评测工具与公布结果在 `bench/`。发行包的入口、`./engine`、`./headless-router` 与 `mindmem-storage` 均从编译产物 `lib/` 加载。

## 验证

质量评测使用公开中文与英文题集，另有跨进程的真实 DSH 安装、问答与删除验证。[评测摘要](BENCHMARKS.md)

```powershell
npm test
node scripts/harness-smoke.mjs
```

这些命令在源码仓库中运行。第二条需要本机装有 `dsh` 和其包管理器。它在临时 DSH_HOME 中安装插件，启动独立的真实 headless 进程，检查选择器收到的状态、生成请求携带的记忆、最终标准输出，以及原生查询和删除。模型传输使用本地固定响应，不消耗 API 额度。设置 `DSH_SMOKE_PACKAGE` 为 `.tgz` 的绝对路径可以验证打包后的同一流程。
