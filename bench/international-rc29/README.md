# RC29 与 Mem0 OSS 的英文证据检索对照

在相同的公开对话、问题、编码器和引用上限下，对比 `dsh-mind-mem-plugin@0.13.0-rc.29` 与 `mem0ai@3.3.1` 的本地检索。两边都真实写入和查询。这里的“命中”指找到了标注来源，无法据此判断最终回答是否正确。历史版本使用过这些公开材料做开发，以下为公开集回放。

RC29 在 LoCoMo 找到至少一条相关原话的题数多 45 道，Mem0 在 LongMemEval-S 找到至少一个相关会话的题数多 18 道。两个数据集的计分单位不同，分别报告。

## LoCoMo-10

每个说话人独立建库，每题分别查两人，每人最多取第一条公开引用。命中按原始发言 ID 计算。10 段对话的 5,882 条发言全部提交。1,986 道题中排除 446 道第 5 类对抗题、4 道证据为空的题和 9 道有无效证据 ID 的题。其余 1,527 题逐题配对，含 366 道受预算限制无法集齐证据的题。

| 指标 | RC29 | Mem0 OSS | RC29 减 Mem0，百分点及配对 95% 区间 |
|---|---:|---:|---:|
| 命中至少一条原话 | 689/1,527（45.12%） | 644/1,527（42.17%） | +2.95 [+0.35, +5.05] |
| 命中全部原话 | 541/1,527（35.43%） | 515/1,527（33.73%） | +1.70 [−0.14, +3.27] |
| 每题平均证据覆盖率 | 39.36% | 37.20% | +2.15 |

至少命中一条时，两边都命中 568 题，仅 RC29 命中 121 题，仅 Mem0 命中 76 题，双方都漏掉 762 题。RC29 在单跳题（413 比 383）和多跳题（99 比 79）找到更多相关发言，在时间题（159 比 161）和开放域题（18 比 21）略少。多跳题的 278 题中只有 24 题能在引用上限内集齐证据，双方实际集齐 0 题和 1 题。只有 10 段独立对话，区间会受个别对话影响。[汇总和分题型结果](./locomo-metrics.json)

## LongMemEval-S

原始 500 题中，30 道 `_abs` 题用于考察拒答，排除后覆盖全部 470 道可答题。每题独立建库，保留作者给定的完整会话序列及干扰项。22,419 次会话中只提交用户发言，跳过 8 条全空白输入，共 114,894 条，每题 197–305 条。双方都不读取助手发言。

主指标按前两条引用所在的会话与 `answer_session_ids` 的交集计分。重复会话占用两个名额，只记一次命中。71 题需要至少三个会话，仍计入分母。命中会话可能只找到了同一会话中无关的用户发言，尤其在答案仅见于助手发言的题上。因此也单独核对有用户侧 `has_answer` 标注的 419 题，要求找对具体发言。另报告首条引用所在会话的命中情况。

| 指标 | RC29 | Mem0 OSS | RC29 减 Mem0，百分点及配对 95% 区间 |
|---|---:|---:|---:|
| 两条内命中至少一个相关会话 | 422/470（89.79%） | 440/470（93.62%） | −3.83 [−6.17, −1.49] |
| 两条内命中全部相关会话 | 267/470（56.81%） | 281/470（59.79%） | −2.98 [−6.38, +0.43] |
| 首条命中相关会话 | 407/470（86.60%） | 414/470（88.09%） | −1.49 [−4.26, +1.28] |
| 两条内命中至少一条标注的用户发言 | 331/419（79.00%） | 330/419（78.76%） | +0.24 [−3.58, +4.06] |
| 两条内命中全部标注的用户发言 | 159/419（37.95%） | 168/419（40.10%） | −2.15 [−5.49, +1.19] |

按两条内命中任一会话计，两边都命中 412 题，仅 RC29 命中 10 题，仅 Mem0 命中 28 题，双方都漏掉 20 题。18 题净差距中有 16 题来自 `single-session-assistant`（37/56 比 53/56）。该类问题依赖助手消息，双方只能通过同一会话的用户消息间接命中。两套系统在标注用户发言的命中率上相近，集齐相关发言或会话的题数均为 Mem0 更多。

RC29 接纳了 89,057 条输入，在 51 题返回一条公开引用，其余 419 题均返回两条。Mem0 接纳全部 114,894 条输入，每题均返回两条。引用数、准入、保留和排序策略都会影响结果。

按原始时间稳定排序。69 题共 6,664 条用户发言晚于题目时间，主结果沿用作者的整段历史，插件的检索时刻设为最后一条输入和问题两者中较晚者再加 1 毫秒。仅看没有这类时间倒置的 401 题，至少命中一个会话为 353 比 372，命中全部会话为 232 比 244。[汇总和分题型结果](./longmem-metrics.json)

## 对照条件

- 插件调用 `factsForWrite`、`MemoryEngine.write`（`captureEpisodes: 'conversation'`）、`selectMemory` 和 `responseContext`。保留产品默认的准入、保留期和检索规则，启用本地语义检索，`mind:true`、`reasoner:false`，无近期消息。只统计响应中实际公开的引用，空返回按未命中计，不从内部候选补取。
- Mem0 使用官方 JS SDK 的 `mem0ai/oss`、`memory` 向量存储和 `add(..., {infer:false})` 逐条保留原文。调用 `search` 并限制同一用户，沿用 SDK 的默认检索和排序。日期作为元数据保存。两边的 SQLite 记忆库都在内存中创建，身份和历史相互隔离。问题、输入仅带顺序编号，不向检索器传入题型、金标来源、答案或上游含答案提示的 ID。
- 模型为量化的 BGE-small-en-v1.5，每次单独编码一条文本，最长 512 个 token，取首 token 的 384 维向量并做 L2 归一化。两套客户端的嵌入请求经同一进程内适配器执行，未运行模型服务。SQLite 仅按模型、分词器和文本哈希缓存原始向量。SDK 遥测关闭，适配器拒绝其他请求。双方仍按各自规则组织用于嵌入的文本。
- `writes` 是写入时返回成功的发言数，后续仍可能过期或被淘汰。`returned` 依次给出返回 0、1、2 条引用的题数。每题覆盖率为命中的不同金标数除以该题金标总数，最后按题平均。差值用未舍入的数值计算。配对自助法以 7231 为种子重采样 10,000 次，LoCoMo 按整段对话抽取并按题汇总，LongMemEval-S 在各题型内按题抽取，区间取差值分布的 2.5% 和 97.5% 分位点。

此对照不含 Mem0 默认的模型抽取、托管服务、最终问答生成、拒答判断或完整 DSH 宿主流程。结果不宜与官方问答榜单比较，也不用于推断线上延迟和吞吐量。

## 复现

实测 Node.js 24.18.0。使用仓库根目录和 `bench` 的锁文件，在干净的对应版本检出目录执行。下列命令把公开数据和模型放在被忽略的 `dist/int29`。本次取数时 Hugging Face 主站连接失败，通过镜像获取了 LongMemEval-S 和两个编码器文件，均通过既定 SHA-256 校验。[LoCoMo 固定版本](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/data/locomo10.json) · [LongMemEval-S 固定版本](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/blob/98d7416c24c778c2fee6e6f3006e7a073259d48f/longmemeval_s_cleaned.json) · [BGE 固定版本](https://huggingface.co/Xenova/bge-small-en-v1.5/tree/ea104dacec62c0de699686887e3f920caeb4f3e3)

```powershell
npm ci
npm ci --prefix bench
New-Item -ItemType Directory -Path dist/int29
git archive --format=tar --output=dist/int29/rc29.tar da09a6a227a950d2ef5b43615faa59a550cd445f lib
tar -xf dist/int29/rc29.tar -C dist/int29
$hub = "https://huggingface.co"
$bge = "$hub/Xenova/bge-small-en-v1.5/resolve/ea104dacec62c0de699686887e3f920caeb4f3e3"
curl.exe -fL "https://raw.githubusercontent.com/snap-research/locomo/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/data/locomo10.json" -o dist/int29/locomo10.json
curl.exe -fL "$hub/datasets/xiaowu0162/longmemeval-cleaned/resolve/98d7416c24c778c2fee6e6f3006e7a073259d48f/longmemeval_s_cleaned.json" -o dist/int29/longmem.json
curl.exe -fL "$bge/tokenizer.json" -o dist/int29/tokenizer.json
curl.exe -fL "$bge/onnx/model_quantized.onnx" -o dist/int29/bge.onnx
node --test bench/international-rc29/metrics.test.mjs
foreach ($corpus in 'locomo','longmem') {
  node bench/international-rc29/run.mjs $corpus mem0
  node bench/international-rc29/run.mjs $corpus dsh
  node bench/international-rc29/score.mjs $corpus
}
```

运行前按 [data.mjs](./data.mjs) 中的完整哈希验证语料与模型。每份汇总保留数据、模型、评测依赖锁文件、SDK 实现和本次插件编译产物的 SHA-256。代码文本统一为 LF 换行。插件哈希按 `lib` 下的相对路径排序，对每个 JS 文件取哈希，再对路径和哈希组成的 JSON 数组取哈希。

同一协议中断后可重新执行，已有结果会跳过。并行时可把同一条 `run.mjs` 命令分成两条，分别在末尾附加 `0 2` 和 `1 2`，待两条都结束再计分。将环境变量 `INT29_VERIFY` 设为 `1` 可重跑并逐项比对已有记录。此次用 `0 470` 分别重跑两个数据集首个历史的双方检索，写入数、向量请求条数和全部引用均一致。

更换协议或独立复验请使用新的工作目录。原始语料、模型、逐题来源和向量缓存只留在本机，发布内容限于脚本和汇总结果。
