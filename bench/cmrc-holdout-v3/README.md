# 第三轮独立中文来源检索对照

CMRC 2018 作者公开 dev 原题与答案字符位置用于确定被标注的原句。排除前两批测试的 160 篇文章的 ID、规范化标题和全文，按新种子取 128 篇，每八篇为一个检索库。16 个独立库共有 1,449 条原文，475 题具有可精确映射的来源标签。主指标 Hit@2 衡量前两条返回证据是否包含可接受的标注句，辅报 Hit@1。这项实验并未测量官方阅读理解问答准确率。[冻结协议](protocol.json) · [作者数据](https://github.com/ymcui/cmrc2018)

DSH rc.2、候选包和 Mem0 OSS 3.3.1 原文模式均使用本地 BGE-small-zh-v1.5。按检索库进行一万次配对 bootstrap 并给出 95% 百分位区间。每臂对本地向量流量进行监测，发生传输或响应体错误的运行不得评分。补充对照使用 BM25，在同一组原句上取前两句。词项包括连续汉字的单字和双字组合以及拉丁字母数字词，参数 k1=1.2、b=0.75。

```powershell
python bench/cmrc-holdout-v3/prepare.py
node bench/cmrc-holdout-v3/run.mjs release
node bench/cmrc-holdout-v3/run.mjs mem0
python bench/cmrc-holdout-v3/bm25.py
node bench/cmrc-holdout-v3/run.mjs candidate $candidateArchive
python bench/cmrc-holdout-v3/score.py bench/cmrc-holdout-v3
```
