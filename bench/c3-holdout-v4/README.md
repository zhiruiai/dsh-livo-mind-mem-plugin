# 第四轮中文对话独立确认

从 C³-D 公开 test 中排除前三轮共 288 个场景 ID，以及删除空白后相同的完整对话。以 `dsh-c3-independent-v4/` 为种子，按 SHA-256 取新的 160 个对话，每场取一道原题。每个对话单独入库。实验开始前固定了输入、金标、指标和各组。题干交给检索器，选项只交给共享读者。[协议与哈希](protocol.json) · [数据作者](https://github.com/nlpdata/c3)

主指标为读者对官方选择题的准确率。每个系统最多返回两条证据，每条最多 160 个 Unicode 字符。所有组使用同一台单槽 CPU Qwen2.5-1.5B-Instruct Q5_K_M。相同的问题、证据和读者设置用同一份响应，减少推理抖动。用逐场配对 bootstrap 重采样一万次估计差值区间，辅报双侧精确 McNemar 检验。[模型哈希和本地服务命令](../c3-holdout-v3/README.md)

从项目根目录复现。各轮模型服务可共享，各轮 reader-cache 文件彼此独立。同一目录的读者脚本串行运行。

```powershell
python bench/c3-holdout-v4/prepare.py
node bench/c3-holdout-v4/recent.mjs
node bench/c3-holdout-v4/retrieve.mjs release dist/dsh-mind-mem-plugin-0.13.0-rc.3.tgz c241417bae01622b4f1ed6f639b3a09aa7a78eaaa8b89734d26e1fc5e1985042
node bench/c3-holdout-v4/retrieve.mjs mem0
node bench/c3-holdout-v4/retrieve.mjs candidate $candidateArchive $candidateSha
node bench/c3-holdout-v4/reader.mjs closed recent release mem0 candidate
python bench/c3-holdout-v4/score.py
```

完整评分保存到 `metrics.json`，`questions.csv` 记录各题选项，`audit.csv` 对应每题实际返回的来源。另有 [中文无关主题、跨主体和撤回测试](../c3-controls-v4/README.md)。
