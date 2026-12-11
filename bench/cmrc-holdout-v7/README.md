# 中文资料检索与抽取式问答

| 指标 | RC7 | RC6 | Mem0 原文 | RC7 与 Mem0 之差，百分点（95% 区间） |
| --- | ---: | ---: | ---: | --- |
| 第一条引文命中 | 261/363 | 261/363 | 246/363 | +4.13（−0.83，+8.77） |
| 前两条引文命中 | 303/363 | 303/363 | 287/363 | +4.41（+1.65，+6.87） |
| 最终回答精确匹配 | 57/96 | 57/96 | 55/96 | +2.08（−4.17，+8.33） |

在这些新文章上，RC7 的前两条引文比 Mem0 多命中 16 题。问答多答对 2 题，差值区间仍跨过零。RC6 已有同样的表现。[逐题命中与请求指纹](metrics.json)

RC8 和 RC9 均重新从空库检索这批资料并复核请求，得到相同的三个汇总数字。可以用 `reader.py` 的 `--candidate-file` 与 `--output` 参数对单独目录中的候选结果打分。[RC8 回归](rc8-metrics.json) · [RC9 回归](rc9-metrics.json)

本轮从 CMRC 2018 的公开开发集选取 96 篇资料。先按文章编号、归一化标题和正文排除以往 288 篇，再按固定种子取样，每 8 篇组成一个独立检索库。363 道原题有能精确定位到原句的官方答案，用于计算前两条引文的命中率。每篇再按题号哈希选一题，共 96 题，检验同一个读者最终能否给出任意一个官方参考答案。[作者数据与许可](https://github.com/ymcui/cmrc2018) · [封存协议](protocol.json)

两套系统从空库逐句写入，通过各自原生接口检索。Mem0 用 OSS JavaScript 3.3.1 的原文模式。双方共用 BGE-small-zh-v1.5 和 Qwen2.5-1.5B-Instruct Q5_K_M。每题取系统实际返回的至多两段引文，各截取前 160 个 Unicode 字符，并核对其来源。两臂中完全相同的读者请求共用同一条回复。答案按 NFKC 归一化，忽略大小写、空格及标点，整条匹配才计正确。以 8 篇资料组成的库为单位做 10,000 次配对重采样，计算准确率差的 95% 区间。公开题可能存在于模型训练数据中。这项测试考查使用已存资料回答问题的能力。

在仓库根目录安装 `bench` 依赖，并按中文对话评测的环境说明启动本地向量服务和读者。首次运行先生成第三轮输入，供本轮排除重复文章。设定 RC7 的路径与公开校验值后，可使用以下命令复跑。[模型与服务参数](../c3-holdout-v7/README.md)

```powershell
python bench/cmrc-holdout-v3/prepare.py
python bench/cmrc-holdout-v3/prepare.py --round7
$env:BLIND_EVAL_DIR = (Resolve-Path bench/cmrc-holdout-v7).Path
$env:BLIND_OUTPUT_DIR = $env:BLIND_EVAL_DIR
node bench/cmrc-holdout-v3/run.mjs mem0
$env:BLIND_OUTPUT_DIR = Join-Path $env:BLIND_EVAL_DIR 'rc6'
node bench/cmrc-holdout-v3/run.mjs candidate dist/dsh-mind-mem-plugin-0.13.0-rc.6.tgz
$env:BLIND_OUTPUT_DIR = $env:BLIND_EVAL_DIR
node bench/cmrc-holdout-v3/run.mjs candidate $rc7Archive
python bench/cmrc-holdout-v7/reader.py mem0 rc6 candidate --candidate-sha $rc7Sha
```
