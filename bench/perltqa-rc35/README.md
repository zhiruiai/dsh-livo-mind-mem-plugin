# PerLTQA 中文证据检索

使用 [PerLTQA 中文数据的固定版本](https://github.com/Elvin-Yiming-Du/PerLTQA/tree/8d9e19868e239740ef701e603ec205cd581f221b/Dataset/zh)，按作者提供的 `Reference Memory` 标识评估证据排序。测试范围限于原文写入与检索。没有调用问答模型，没有测量 DSH 最终回答、Mem0 自动抽取或云服务。这里的成绩不能作为官方问答榜单排名。

## 混合检索

[主试验协议](mixed.protocol.json) 覆盖全部 32 名有中文问题的人物和全部 8,593 道题。每个人物的个人资料、社交关系、事件和对话共同参与检索。系统只收到问题正文，没有提供题型、答案、记忆锚点或参考来源。首条命中率是主指标，前两条命中率是次指标。分题型结果用于观察误差分布。

| 题型 | 题数 | RC35 首条 | Mem0 首条 | RC35 前两条 | Mem0 前两条 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 个人资料 | 357 | 322 | 305 | 331 | 320 |
| 社会关系 | 897 | 637 | 635 | 733 | 786 |
| 事件 | 4,501 | 3,438 | 2,392 | 3,652 | 3,212 |
| 对话 | 2,838 | 0 | 998 | 0 | 1,750 |
| 合计 | 8,593 | 4,397 | 4,330 | 4,716 | 6,068 |

RC35 首条多命中 67 题，相差 +0.78 个百分点，95% 区间为 ［−2.47，+3.56］，无法确认整体领先。前两条少命中 1,352 题，相差 −15.73 个百分点，区间为 ［−19.51，−12.28］。事件题的首条命中多 1,046 题，但对话题全部未命中。[分题型配对区间和传输审计](mixed.results.json)

个人资料的每个字段、每段社会关系、每个事件的 `content` 和每段对话的 `contents` 各算一个来源。资料和关系沿用 [RC7 转换格式](../perltqa-rc7/prepare.py)。对话保留时间、发言顺序与原始说话人。事件不额外提供摘要。2,179 个来源中有 24 段对话正文为空，两组均收到 2,155 个非空来源。5 道题引用空对话，仍计入总题数，两组均按未命中计。

Mem0 写入了全部 2,155 条非空来源，RC35 的观察记录中保留了 1,472 条。按该测试的整段对话导入格式，[写入审计](audit.mjs) 确认 671 段非空对话全部未通过自动写入判定，跳过外层筛选后直接调用引擎也没有保存这些对话。因此这次测试同时反映了写入覆盖率和证据排序。这个结果只适用于这里的整段对话导入方式，不能据此推断逐轮 DSH 聊天的记忆效果。

## 资料与关系复测

[原协议扩展](semantic.protocol.json) 只把个人资料与社会关系写入库，涵盖 32 人、763 个来源和 1,254 道题。它与主试验共用相同的资料与关系题，不能把两次的题数相加。这些人物在过往开发或评测中出现过，结果按公开回归测试解读。

| 来源命中 | RC35 | Mem0 | 相差百分点及 95% 区间 |
| --- | ---: | ---: | ---: |
| 首条 | 1,147 / 1,254 | 1,091 / 1,254 | +4.47 ［+2.50，+6.64］ |
| 前两条 | 1,169 / 1,254 | 1,157 / 1,254 | +0.96 ［−1.36，+3.80］ |

双方均写入全部 763 个来源。首条命中多 56 题，前两条差异的区间跨零。单看社会关系题的前两条，RC35 比 Mem0 少命中 6 题。[分组计数与配对区间](semantic.results.json)

## 对照条件

- [同一检索程序](../cmrc-holdout-v3/run.mjs) 按固定顺序写入同一批原文，按人物隔离。RC35 从安装包加载记忆引擎、选择器和引用生成函数，每人新建一个内存库，禁用模型推理。Mem0 OSS JavaScript 3.3.1 调用原生 `add` 与 `search`，使用 `infer: false`，按 `user_id` 隔离。
- 两组共用本地 512 维 `bge-small-zh-v1.5`，每题最多两条不同的来源。长输入受 [BGE 服务](../embeddings.mjs) 的 512 token 截断限制。双方采用自己的写入、筛选和排序逻辑，向量请求次数可能不同。
- [评分程序](score.py) 检查安装包、输入和标签哈希，拒绝问题缺失、重复、越权来源及向量传输异常。分差以 RC35 减 Mem0 计算，95% 区间是按人配对、有放回地抽取 32 人，重复 10,000 次得到的百分位区间，随机种子为 `20261212`。区间跨零时，当前样本不足以区分两者。

全量混合检索中，Mem0 第一次整库运行的传输审计记录了 1 次 fetch 异常和 1 次正文异常，程序拒绝输出该轮成绩。[复跑程序](replay.py) 依次每 4 人分为一组，共 8 组，各自从空库运行原检索程序。每个人的全部数据和提问保留在同一个库中，顺序不变。Mem0 3.3.1 先用用户标识过滤，再计算相似度并取前两条，因此分库不会改变同一用户的候选来源。程序检查各组输入哈希、人员和题目顺序，任何一组出现传输异常都需要整组重跑。只合并 8 组通过审计的结果。

本次复跑 8 组均首次成功。另用 1,254 道资料和关系题交叉验证分组方式，Mem0 单库与分组运行的每一条返回来源及其顺序、每个人的写入计数均完全一致。

## 复现

在项目根目录使用 Node.js 24 和 Python 3.10 或更新版本，保证命令行可用 `tar`。安装基准依赖后，在独立终端启动本地 embedding 服务。将 `$modelDir` 指向包含 `bge.onnx` 和 `tokenizer.json` 的目录，参考 [BGE 文件校验值](../c3-holdout-v3/README.md)。

```powershell
npm ci --prefix bench
node bench/embeddings.mjs $modelDir 19872
```

另开一个终端，使用完整 Git 历史、Python 3.12+ 与 npm 11.16.0 重建 RC35 安装包。[写入审计](audit.mjs) 从临时解包目录加载同一份代码。分组复跑时 `bench` 和 `dist` 需位于支持硬链接的同一文件系统，供原程序校验实际安装的 SDK 版本。[数据转换程序](prepare.py) 首次运行下载两份官方 JSON，之后使用 `dist/perlt35` 的本地缓存。两轮共享工作输入文件，需逐轮完成后再切换。

```powershell
python bench/desktop-core-validation/repack.py 35 dist/rc35-replay
$candidateArchive = 'dist/rc35-replay/dsh-mind-mem-plugin-0.13.0-rc.35.tgz'
python -m tarfile -e $candidateArchive dist/rc35-replay --filter data
$env:BLIND_EVAL_DIR = (Resolve-Path bench/perltqa-rc35).Path
foreach ($mode in @('mixed', 'semantic')) {
    python bench/perltqa-rc35/prepare.py $mode
    if ($LASTEXITCODE) { throw "prepare $mode" }
    $protocol = Get-Content "$env:BLIND_EVAL_DIR/protocol.json" -Raw | ConvertFrom-Json
    if ((Get-FileHash $candidateArchive -Algorithm SHA256).Hash -ne $protocol.candidate_sha256) {
        throw 'RC35 archive SHA-256 mismatch'
    }
    $env:BLIND_OUTPUT_DIR = Join-Path $PWD "dist/perlt35/$mode"
    node bench/cmrc-holdout-v3/run.mjs candidate $candidateArchive
    if ($LASTEXITCODE) { throw "candidate $mode" }
    if ($mode -eq 'mixed') {
        node bench/perltqa-rc35/audit.mjs dist/rc35-replay/package/lib
        if ($LASTEXITCODE) { throw 'audit' }
        python bench/perltqa-rc35/replay.py
        if ($LASTEXITCODE) { throw 'mixed replay' }
    } else {
        node bench/cmrc-holdout-v3/run.mjs mem0
        if ($LASTEXITCODE) { throw 'semantic mem0' }
        python bench/perltqa-rc35/score.py semantic
        if ($LASTEXITCODE) { throw 'semantic score' }
        python bench/perltqa-rc35/replay.py --check-semantic
        if ($LASTEXITCODE) { throw 'semantic replay' }
    }
}
```

汇总文件只保留计数、差值、区间和校验信息。原始数据、题目与逐题预测留在本地。
