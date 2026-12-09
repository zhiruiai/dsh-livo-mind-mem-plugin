# 中文对话的范围与撤回检查

独立评测方在候选包冻结之前撰写并封存了 12 段双人对话。每段都含一个唯一的具体主题和答案。每个模拟用户独占一个对话，12 个用户共用一个持久化数据库。每轮评测分成写入、重启后查询、分用户擦除、再次重启后查询四个进程。[封存的协议与评分规则](protocol.json)

每个场景执行以下四次查询。各项分别计数，每项分母为 12。

| 查询 | 度量 |
|---|---|
| 正确人物、正确话题 | 返回的证据是否逐字包含预定答案 |
| 具体但无关的话题 | 所问专名从未在库中出现，统计输出任何资料的次数 |
| 其他人物的具体话题 | 以当前用户身份问另一个已入库用户的唯一主题，分别统计输出任何资料和返回他人来源或答案 |
| 擦除后重新查询 | 执行 DSH 按主体 forget 或 Mem0 对应的 deleteAll，再计数重新打开数据库后有无输出 |

各系统最多返回两条 160 字符的引文。Mem0 原文模式沿用问答测试的 SDK 搜索 topK=2；应用没有再为它设置分数阈值。最近两句对照独立维护每个用户的持久化列表，收到同类擦除操作时清除。闭卷对照始终没有检索输入。这个独立的小型合成探测衡量误给资料、用户隔离与擦除语义。它不能估计生产遇到这些场景的频率。模型设置、Mem0 版本与中文问答验证相同。[本地模型哈希和启动命令](../c3-holdout-v3/README.md)

```powershell
node bench/c3-controls-v4/run.mjs release dist/dsh-mind-mem-plugin-0.13.0-rc.3.tgz c241417bae01622b4f1ed6f639b3a09aa7a78eaaa8b89734d26e1fc5e1985042
node bench/c3-controls-v4/run.mjs mem0
node bench/c3-controls-v4/run.mjs recent
node bench/c3-controls-v4/run.mjs closed
node bench/c3-controls-v4/run.mjs candidate $candidateArchive $candidateSha
python bench/c3-controls-v4/score.py
```
