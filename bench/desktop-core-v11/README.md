# 第十一轮中文简答的评分审计

本轮的自动评分有缺陷。保留全部原始结果，不据此宣布胜出。下一轮在调用模型前会对每个标准答案做自检。[查看第十二轮](../desktop-core-v12/README.md)

## 评分缺陷

`b16f5f1` 固定了[题目](cases.json)、[标准答案](gold.json)和[协议](protocol.json)。候选包从 `da09a6a` 构建，`7b92aa9` [锁定安装包](candidate-lock.json)后才查看题目、标准答案与预测。每道题分两次提供信息，在全新会话提问。三组均使用 DSH 0.2.2-rc.5 和本地 Qwen2.5-1.5B-Instruct。Mem0 OSS 3.3.1 使用 `infer:true` 和[原生检索结果](extraction.json)。RC29 中文预设允许在单纯拒答时多调用一次同一模型。

24 道题有 13 道的正则无法完整匹配标准答案。例如第 04 题的“180 元”和第 18 题的“番茄牛腩面”都会被判错。原协议要求匹配整个回答，原始评分标记原样保留。标准比较程序会拒绝这套答案。不能通过改用子串匹配绕过检查，因为这也会把包含相反结论的答案判对。

## 补充盲评

先确定[语义复核标准](rubric.md)。再对三组 72 个回答按题号和原文去重，将 47 个不同答文按哈希打乱，隐藏组别、检索证据及自动评分。另一名独立 AI 评审仅依据题目、标准答案和准则给每个匿名答文打分。表中后三列为语义复核分项，各 8 题。两种评分均保留，复核结果不代替原协议，也不与下一轮合并。

| 真实首答 | 原规则 | 语义复核 | 更新 | 跨记录推理 | 稳定事实与未知 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [RC29](candidate.json) | 3/24 | 7/24 | 2 | 3 | 2 |
| [RC28](baseline.json) | 1/24 | 4/24 | 1 | 1 | 2 |
| [Mem0](mem0-native.json) | 3/24 | 5/24 | 3 | 0 | 2 |

三个系统在最后一列均只答对两道信息不足题。RC29 能从姓名和住址两条记录找到“泉州”，也会把火车发车时间错当作到站时间。第 15 题答“周二和周四”，其中周二没有课，按错答计。[匿名评分](judgments.json) · [逐题对应与汇总](review.json)

## 重算

```powershell
$d = 'bench/desktop-core-v11'
$tmp = Join-Path $env:TEMP ([guid]::NewGuid().ToString('N'))
node bench/desktop-core-v1/blind-review.mjs $d mask "$tmp-masked.json"
node bench/desktop-core-v1/blind-review.mjs $d score "$tmp-review.json"
if ((Get-FileHash "$tmp-review.json").Hash -ne (Get-FileHash "$d/review.json").Hash) { throw 'Review mismatch' }
```
