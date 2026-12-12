# DeepSeek Harness 实际读者与功能测试

同一个插件安装包分别装入全新的 DSH profile。成对问答使用 DSH 0.2.2-rc.5；功能测试同时使用 0.2.2-rc.1 与 0.2.2-rc.5。下列命令从仓库根目录运行。`$archive` 与 `$sha` 指向同一个已核验安装包，两个 `$cli` 变量分别指向对应版本的 `lib/bin.js`。本地中文向量和读者服务见[本轮说明](README.md)。

```powershell
python bench/c3-holdout-v9/host-matrix.py $archive $sha $cli1 $cli5 bench/c3-holdout-v9/host-matrix-local.json
$env:DSH_CLI_JS = $cli5
node bench/c3-holdout-v7/host-reader.mjs $archive $sha bench/c3-holdout-v9/host-paired-local.json --round9
```

第二条命令所选 CLI 供第三条使用。成对问答须先完成预注册的 Mem0 原生抽取步骤。第九轮取抽取子集的前 8 场，不加 `--round9` 则使用第七轮的固定 8 场。两臂轮流先回答，DSH 会话按场景隔离。插件臂每句话单独启动 DSH 写入，再开新会话问原题。Mem0 臂在同一读者前注入同一场景由原生 JavaScript SDK `infer:true` 写入、检索到的原始结果。选项写入系统提示，检索只收到题干。记录完全部实际输出后才读取官方答案，单个有效选项与答案相符才得分。读者都有可能答错已经给足证据的题。每次试验使用新的报告路径，运行中断后的恢复使用原路径和已有逐步记录。[宿主驱动](../c3-holdout-v7/host-reader.mjs) · [封存协议](protocol.json)

本地矩阵覆盖 headless、需登录的 Web/RPC、九轮中文对话、20 步补充追问、混合两位讲话人与笔记的 9 步测试，以及交换人名和删除的 14 步职业归属测试。成对问答比较两种记忆后端，功能测试检查具体行为。真实性能边界应分别查这两类结果。[矩阵驱动](host-matrix.py)

## 本地读者在真实 Harness 的得分

所有行使用 DSH 0.2.2-rc.5、同一套本地 Qwen2.5-1.5B 权重和 Mem0 OSS 3.3.1 原生抽取。四次成对运行中的最终答案均符合选项格式，也都成功写入了对话。RC9 与 RC10 运行时，Mem0 使用相同的已存证据，各自重新请求了一次读者。

| 原题与封包 | 插件 | Mem0 | 插件独对 / Mem0 独对 | 原始记录 |
| --- | ---: | ---: | ---: | --- |
| 第七轮复测，RC9 | 3/8 | 2/8 | 1 / 0 | [第七轮 RC9](../c3-holdout-v7/host-reader-rc9.json) |
| 第七轮复测，RC10 | 3/8 | 2/8 | 1 / 0 | [第七轮 RC10](host-history-rc10.json) |
| 第九轮预选，RC9 | 4/8 | 4/8 | 0 / 0 | [第九轮 RC9](host-reader-rc9.json) |
| 第九轮预选，RC10 | 4/8 | 3/8 | 1 / 0 | [第九轮 RC10](host-reader-rc10.json) |

第九轮两款插件均答对四题。两遍原生 Mem0 回答相差一题，因此单次八题领先一题不足以证明升级提升了整体质量。

## RC10 安装包在两个实际 CLI 的首轮表现

| 功能 | DSH 0.2.2-rc.1 | DSH 0.2.2-rc.5 |
| --- | ---: | ---: |
| headless 安装与跨会话读写 | 通过 | 通过 |
| Web/RPC 认证及记忆控制 | 通过 | 通过 |
| 跨会话中文对话 | 9/9 | 9/9 |
| 回答后续追问 | 20/20 | 20/20 |
| 两位发言人与个人笔记 | 9/9 | 8/9 |
| 两组联系人职业和删除 | 12/14 | 14/14 |

12 组中 10 组全过，逐项评分的中文检查共 101/104。rc.1 的读者在清除记忆后两次猜测职业为“工程师”。rc.5 的读者在清除记忆后猜测地点为“地下一层”，该轮日志未检出两条已删除的地点。保留全部首次输出。[完整矩阵](host-matrix-rc10.json) · [rc.1 联系人](host-matrix-rc10-contacts-0.2.2-rc.1.json) · [rc.5 联系人](host-matrix-rc10-contacts-0.2.2-rc.5.json)

## 发言顺序的单项验证

在额外的自拟检查中，每组给定两条有不同署名的发言和可信的记录时间，相关性排名把后一句放在第一位。四组内容各对换一次先后，读者只需答出较早或较晚开口的人。两臂共用相同的 Qwen 和问题，仅更换从相应安装包导入的呈现函数。RC9 答对 1/8，RC10 答对 8/8。此项专门测量呈现方式，没有调用检索或 DSH，用例独立于 C³ 盲测。[自拟输入与读者原答复](host-presentation-unit.json) · [复现脚本](reader-order.mjs)
