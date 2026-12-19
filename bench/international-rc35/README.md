# 英文公开题集 · RC35 与 Mem0 OSS

[返回主页](../../README.md#公开测评)　·　[LongMemEval 明细](longmem-metrics.json)　·　[LoCoMo 明细](locomo-metrics.json)　·　[作者评分函数的输出](scorer-metrics.json)

在同一个最多两条原话的预算内，RC35 在 LongMemEval-S 上比 Mem0 多找全 **22 题**所需的会话，少命中 **15 题**的任一相关会话。LoCoMo 上，RC35 多命中 45 题的任一参考原话。固定样本上，读者的 F1 差异还不能确定。

这两套语料曾用于开发。两组均重新从空库写入，复用经校验的原文向量。检索与 [RC33 对照](../international-rc33/README.md) 逐题一致。本轮新增了与上游评分器的交叉核验及固定抽样问答。没有使用官方托管评测或第三方排行榜。

**RC36 复测。** 使用 [RC36 冻结提交](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/commit/0b58a817287dc8cb3fe6957cdd58e244c2c4bd42) 的编译产物重建索引，插件 JavaScript 指纹为 `413d1da7bf0b848e86608f1ee708a31e4a3cf5b6a0f0000d9a1b755163cc6623`。LongMemEval-S 的 470 份和 LoCoMo 的 10 份输出与 RC35 逐文件一致，包括每题的原话 ID 与顺序。Mem0 沿用同一份检索输出。下文英文检索成绩对这两个版本都成立。100 题短答只在 RC35 提交给阅读器一次。

**RC37 复测。** 按[冻结的 RC37 源码](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/commit/89071a183d823e7e896bb97303f20dae4265132c)重建空库，复用已校验的英文向量，重新运行两套题集的插件检索。95 个 JavaScript 文件的统一换行指纹为 `d4eb48dcb15ae91843a1bb55b030bfc1cd83212ef5eddde959dd912554a00870`。480 份输出和前两版逐字节一致。Mem0 排名与 100 道问答沿用本页首测记录。

## LongMemEval-S · 会话和发言

[ICLR 2025 论文](https://arxiv.org/abs/2410.10813) · [数据版本](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/blob/98d7416c24c778c2fee6e6f3006e7a073259d48f/longmemeval_s_cleaned.json) · [上游筛选](https://github.com/xiaowu0162/LongMemEval/blob/9e0b455f4ef0e2ab8f2e582289761153549043fc/src/retrieval/run_retrieval.py) · [上游评分器](https://github.com/xiaowu0162/LongMemEval/blob/9e0b455f4ef0e2ab8f2e582289761153549043fc/src/retrieval/eval_utils.py)

**贴近上游检索口径的 419 题。** 500 题中，30 题考查拒答，另有 51 题没有标注能回答问题的用户发言。按作者的 `has_answer` 标签保留其余题目，并逐个剔除没有用户侧答案的目标会话。两组只写入用户发言。第一条引用既可核对具体发言，也可核对它所在的会话。

| 指标 | RC35 | Mem0 OSS 3.3.1 | 差值的配对 95% 区间，百分点 |
| --- | ---: | ---: | ---: |
| 第一条命中标注发言 | 258/419 · 61.58% | 251/419 · 59.90% | [−2.39, +5.73] |
| 第一条命中任一目标会话 | 366/419 · 87.35% | 358/419 · 85.44% | [−0.72, +4.77] |
| 两条内命中标注发言 | 330/419 · 78.76% | 330/419 · 78.76% | [−3.82, +3.82] |
| 两条内命中任一目标会话 | 385/419 · 91.89% | 387/419 · 92.36% | [−2.86, +1.91] |
| 两条内找全目标会话 | 279/419 · 66.59% | 240/419 · 57.28% | [+5.25, +13.37] |

**与历史版本可比的 470 题。** 沿用全部 `answer_session_ids`，包括只有助手提供答案的会话。回答可能来自同一会话的其他发言，所以找到会话不能证明拿到了答案。

| 指标 | RC35 | Mem0 OSS 3.3.1 | 差值的配对 95% 区间，百分点 |
| --- | ---: | ---: | ---: |
| 两条内找全相关会话 | 303/470 · 64.47% | 281/470 · 59.79% | [+0.85, +8.51] |
| 两条内命中任一相关会话 | 425/470 · 90.43% | 440/470 · 93.62% | [−5.53, −0.85] |
| 上游会话 NDCG@2 | 0.8330 | 0.8085 | [−0.43, +5.32] |

- 双方各收到 114,894 条发言。RC35 记录 89,057 条，Mem0 记录 114,894 条。71 题需要超过两段会话。只分析全部记录均不晚于提问时间的 401 题，找全会话变为 255 比 244，任一命中为 356 比 372。
- 先截取返回的原话，再映射到会话。同一会话重复占用两个位置时只计一次，不额外补位。重复出现的题数为 RC35 105 题、Mem0 176 题。两条预算由项目设定，上游常用的 5 条和 10 条指标没有测量。
- [核分脚本](official.py) 直接调用 `evaluate_retrieval`。上游 DCG 的第二位分母为 log₂(2)，前两位等权，NDCG@2 不区分这两个位置的先后。所有会话指标均为检索分。本轮未运行 500 题的生成与模型裁判。

## LoCoMo · 原话检索与回答

[ACL 2024 论文](https://aclanthology.org/2024.acl-long.747/) · [原始数据](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/data/locomo10.json) · [上游评分器](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/task_eval/evaluation.py)

从 10 段对话的 1,986 题中排除 446 道对抗题，以及 13 道缺证据或无法映射证据的题。两位说话人分开建库，每人只取第一条原话。RC35 记录 5,657/5,882 条，Mem0 记录 5,882/5,882 条。366 题的全部引用超出该预算。

| 指标 | RC35 | Mem0 OSS 3.3.1 | 差值的配对 95% 区间 |
| --- | ---: | ---: | ---: |
| 至少一条标注原话 | 689/1,527 · 45.12% | 644/1,527 · 42.17% | [+0.35, +5.05] 个百分点 |
| 找全标注原话 | 541/1,527 · 35.43% | 515/1,527 · 33.73% | [−0.14, +3.27] 个百分点 |
| 平均证据覆盖率，按上游逐题计分 | 39.37% | 37.21% | — |
| 100 题短答 F1，满分 100 | 22.57 | 20.67 | [−4.09, +7.65] 分 |

[问答脚本](reader.mjs) 在生成前固定。每段对话将符合条件的问题按 SHA-256 排序，取前 10 道。使用对话序号与过滤后题号构造排序键。两组交替先答，仅向同一个 Qwen2.5-1.5B-Instruct Q5_K_M 提供题目、按时间排列的原话、说话人和日期。提示、温度 0、种子 42 和 32 token 上限一致。200 次回答均保留，触及长度上限分别为 0 次和 4 次。这个样本按对话等权，不能外推为全量问答水平或 DSH 宿主首答成绩。

| 上游类别 | 题量 | RC35 F1 | Mem0 F1 |
| --- | ---: | ---: | ---: |
| 1 · 多跳 | 22 | 21.27 | 10.60 |
| 2 · 时间 | 26 | 9.62 | 5.77 |
| 3 · 开放域 | 7 | 16.19 | 16.19 |
| 4 · 单跳 | 45 | 31.69 | 34.89 |

直接使用上游 `eval_question_answering` 的分数，先求平均再舍入。F1 衡量答案和参考文本的词项重合，不等于答对题数。一道题重复标注了同一条发言，上游按原数组算覆盖率，历史脚本按去重集合算，后者为 39.36% 和 37.20%。

## 复现

插件取自 [RC35 固定提交](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/commit/1a4e85febf80ae3c6889068ae305e5daa1bffb08)。RC35 使用内存 SQLite、`captureEpisodes: conversation`、`reasoner: false`、`mind: true`，只计 `responseContext` 返回的证据。Mem0 使用 JavaScript OSS SDK 3.3.1 的 `add` 和 `search`，以 `infer: false` 写原文。两组共用 BGE-small-en-v1.5。未调用 Mem0 托管服务。

差值均以 RC35 减 Mem0。每项做 10,000 次配对自助重采样，LongMemEval 按问题类型分层，LoCoMo 按整段对话抽取。后者只有 10 个独立簇。区间未对多指标比较校正。

用完整 Git 历史和干净工作目录。实测 Node.js 24.18.0、Python 3.12.10。原始题文、向量、逐题排名与模型回答只保存在本地 `dist/int29`。切换版本时使用新的工作目录。

```powershell
npm ci
npm ci --prefix bench
$dir = "dist/int29"
New-Item -ItemType Directory -Force $dir | Out-Null
git archive --format=tar --output=dist/int29/lib.tar 1a4e85febf80ae3c6889068ae305e5daa1bffb08 lib
python -m tarfile -e "$dir/lib.tar" $dir --filter data
$raw = "https://raw.githubusercontent.com"
$loco = "$raw/snap-research/locomo/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376"
$lme = "$raw/xiaowu0162/LongMemEval/9e0b455f4ef0e2ab8f2e582289761153549043fc"
$hub = "https://huggingface.co"
$bge = "$hub/Xenova/bge-small-en-v1.5/resolve/ea104dacec62c0de699686887e3f920caeb4f3e3"
curl.exe -fL "$loco/data/locomo10.json" -o "$dir/locomo10.json"
curl.exe -fL "$hub/datasets/xiaowu0162/longmemeval-cleaned/resolve/98d7416c24c778c2fee6e6f3006e7a073259d48f/longmemeval_s_cleaned.json" -o "$dir/longmem.json"
curl.exe -fL "$bge/tokenizer.json" -o "$dir/tokenizer.json"
curl.exe -fL "$bge/onnx/model_quantized.onnx" -o "$dir/bge.onnx"
curl.exe -fL "$lme/src/retrieval/eval_utils.py" -o "$dir/eval_utils.py"
curl.exe -fL "$loco/task_eval/evaluation.py" -o "$dir/evaluation.py"
node --test bench/international-rc29/metrics.test.mjs
foreach ($corpus in 'locomo','longmem') {
  node bench/international-rc29/run.mjs $corpus mem0
  node bench/international-rc29/run.mjs $corpus dsh
  node bench/international-rc29/score.mjs $corpus
}
```

问答使用[同一份本地 Qwen 权重](../c3-holdout-v3/README.md)。先按表中 SHA-256 校验 `$readerGguf`，在独立终端启动 llama.cpp 服务。

```powershell
llama-server -m $readerGguf --host 127.0.0.1 --port 19948 -a qwen-1.5b --device none -ngl 0 --no-op-offload --no-kv-offload -np 1 --threads 3 --threads-batch 3 --no-cont-batching --seed 42 --log-disable -c 4096 --cache-prompt
```

回到仓库根目录生成回答并核分。脚本校验两份上游文件哈希，跳过未使用的 BERTScore 导入，为 NumPy 2 补上 `asfarray` 的兼容调用。结果在 `dist/int29/scorer-metrics.json`。不同机器生成结果可能变化。

```powershell
python -m pip install numpy==2.5.1 nltk==3.9.2 regex==2026.9.10
node bench/international-rc35/reader.mjs
python bench/international-rc35/official.py
```

要验证 RC36 或 RC37 的检索，在另一个干净工作目录将上文 `git archive` 的提交替换为 `0b58a817287dc8cb3fe6957cdd58e244c2c4bd42` 或 `89071a183d823e7e896bb97303f20dae4265132c`，运行到 `score.mjs` 为止。在两个目录分别计算 `dist/int29/{语料}/dsh/{代码指纹}/*.json` 的 SHA-256，按历史序号比对。不要将复测目录输入限定为 RC35 的问答核分脚本。
