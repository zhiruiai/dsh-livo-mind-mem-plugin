# RC33 与 Mem0 OSS 的英文证据检索对照

每题最多引用两条原话。LongMemEval-S 上，RC33 集齐相关会话的题数比 Mem0 多 22 道，至少找到一个相关会话的题数少 15 道。LoCoMo 上，RC33 找到至少一条标注原话的题数多 45 道。两个公开集均曾用于开发和调试，以下结果只衡量来源检索，不评判最终回答、拒答或线上性能。

| 数据集与指标 | RC33 | Mem0 OSS | 差值及配对 95% 区间（百分点） |
|---|---:|---:|---:|
| LongMemEval-S，命中任一相关会话 | 425/470（90.43%） | 440/470（93.62%） | −3.19 [−5.53, −0.85] |
| 命中全部相关会话 | 303/470（64.47%） | 281/470（59.79%） | +4.68 [+0.85, +8.51] |
| 命中任一标注用户发言 | 330/419（78.76%） | 330/419（78.76%） | 0.00 [−3.82, +3.82] |
| 命中全部标注用户发言 | 178/419（42.48%） | 168/419（40.10%） | +2.39 [−1.43, +6.44] |
| LoCoMo，命中任一标注原话 | 689/1,527（45.12%） | 644/1,527（42.17%） | +2.95 [+0.35, +5.05] |
| 命中全部标注原话 | 541/1,527（35.43%） | 515/1,527（33.73%） | +1.70 [−0.14, +3.27] |

## 如何解读

- [LongMemEval-S](./longmem-metrics.json) 排除 30 道拒答题，双方只提交用户发言。RC33 接纳 89,057/114,894 条，Mem0 全部接纳。两条引用来自同一会话时只计一次命中，71 题所需会话超过预算。命中相关会话可能没有找到具体答案。在依赖助手回复的题上，双方只能通过用户原话间接命中，RC33 为 37/56，Mem0 为 53/56。主结果使用完整历史。仅看发言均不晚于提问时间的 401 题，集齐会话为 255 比 244，命中任一会话为 356 比 372。
- RC33 处理比较和汇总问题时，若前两条来源相隔不足 20 分钟，会优先考虑另一时段中得分接近且有主题词匹配的证据。相较 [RC29](../international-rc29/longmem-metrics.json)，首条命中相关会话仍为 407/470，集齐会话从 267 题升至 303 题，集齐用户发言从 159 题升至 178 题，命中任一用户发言从 331 题降至 330 题。
- [LoCoMo](./locomo-metrics.json) 将两位说话人分开建库，每人只取第一条引用。命中数与 RC29 相同。表中差值按 RC33 减 Mem0 计算。区间采用 10,000 次配对自助重采样，LongMemEval-S 按题型分层抽题，LoCoMo 按整段对话抽取，后者只有 10 段独立对话。

## 复现

使用 Node.js 24.18.0、`dsh-mind-mem-plugin@0.13.0-rc.33` 和 `mem0ai@3.3.1`。在干净的 RC33 检出目录执行 `npm ci`、`npm ci --prefix bench` 和 `npm run build`。按 [RC29 数据与模型下载说明](../international-rc29/README.md#复现) 将四个输入文件放入新建的 `dist/int29`，跳过其中提取旧版 `lib` 的两条命令。然后在仓库根目录运行以下 PowerShell 命令。

```powershell
git archive --format=tar --output=dist/int29/rc33.tar 616c0ed8c7e12796706831cae66425274c27a18a lib
tar -xf dist/int29/rc33.tar -C dist/int29
node --test bench/international-rc29/metrics.test.mjs
foreach ($corpus in 'locomo','longmem') {
  node bench/international-rc29/run.mjs $corpus mem0
  node bench/international-rc29/run.mjs $corpus dsh
  node bench/international-rc29/score.mjs $corpus
}
```

本次双方均从空记忆库重新写入并查询，复用按模型、分词器和文本哈希索引的 BGE-small-en-v1.5 原始向量缓存。插件使用默认准入与保留规则，统计 `responseContext` 实际公开的引用。Mem0 通过本地 OSS SDK 以 `infer:false` 逐条写入原文，不含托管服务或模型抽取。两份汇总保留输入、依赖和插件 JS 的 SHA-256。逐题来源、原始语料及向量仅留在本地。
