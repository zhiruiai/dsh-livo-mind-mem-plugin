# PerLTQA 中文检索复核

只看用户提问后返回的原始记录编号。开发时已看过公开题。没有调用回答模型，没有测量 DSH 的最终回答或 Mem0 自动提取。

- 使用 [PerLTQA 中文数据](https://github.com/Elvin-Yiming-Du/PerLTQA/tree/8d9e19868e239740ef701e603ec205cd581f221b/Dataset/zh) 的 32 个角色、2,155 条非空记录和 8,593 道题。同一个人名下的个人资料、社会关系、事件和多人对话一起检索。每人从独立空库开始，题型、来源和标答均不输入系统，参考记录缺失的 5 题也计入分母。
- 插件按普通对话路径自动写入，关闭推理模型，开启 Mind 和本地 BGE。每四个角色组成一批，八批串行。驱动沿用 `bench/cmrc-holdout-v3/run.mjs`，仅将中文向量服务改到系统分配的独立回环端口，并调整核验模块的导入路径。输入、标答、模型和历史排名均先校验 SHA-256。
- Mem0 OSS 3.3.1 使用 `infer: false` 的历史逐题排名，摘要与 `bench/perltqa-rc35/mixed.results.json` 和 `docs/rc45-metrics.json` 的对照组一致。未重新计时。评分沿用 `bench/perltqa-rc35/score.py`，按人物配对自助抽样 10,000 次。主指标为首条命中，次指标为前两条命中。差值单位为百分点。
- `summary.json` 含各题型命中数、配对胜负及置信区间。`audit.json` 仅含汇总和各角色的匿名计数，不含姓名、问答和原始记录。

在本目录执行 `python audit.py` 即可离线复核首条及前两条的总命中数、配对胜负和 95% 区间，不需下载模型或题库。

## 在仓库根目录复跑

准备 Node.js 24、Python 3.12、tar 和 `npm ci --prefix bench` 安装的依赖，按 `bench/perltqa-rc35/README.md` 完成 mixed 数据准备和 Mem0 原文基线。若同时准备过 semantic 数据，先执行 `python bench/perltqa-rc35/prepare.py mixed` 切回全量协议。中文 BGE 模型的 `bge.onnx` 和 `tokenizer.json` 放在 `dist/bench-models`。程序自动启动独立向量服务，结束后关闭。

将本目录的 `replay.py` 和 `audit.py` 复制到新建的 `dist/check-perltqa`。测试包置于 `dist`，执行以下命令。

```powershell
python dist/check-perltqa/replay.py dist/dsh-mind-mem-plugin-1.1.0-rc.5.tgz 47076ec679875afaf13617ebdb463135aaeb334a152d6884b83016fc09459673 rc5
python dist/check-perltqa/audit.py rc5
```

结果写到 `dist/check-perltqa/rc5`，要求此前没有该目录。对照 `summary.json` 中双方的 `rows_sha256` 和 `audit.json` 核验重复性。原始数据和逐题输出只保存在本机。
