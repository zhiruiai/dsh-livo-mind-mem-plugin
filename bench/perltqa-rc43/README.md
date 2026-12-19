# PerLTQA · 中文证据检索

[项目首页](../../README.md#公开测评)　·　[公开题集论文](https://aclanthology.org/2024.sighan-1.18/)　·　[检索协议](../perltqa-rc35/mixed.protocol.json)　·　[DSH 最终回答](../desktop-core-validation/RC41.md)

**首条命中率为 61.57%，前两条命中率为 72.01%。** 每题只输入问题正文。用公开标注的 `Reference Memory` 对照返回的来源标识。32 人、8,593 题全部纳入，包括 5 道对应空对话的题。分母中还包含原文未能入库的题。这项指标不检查生成的答案。

| 系统与写入方式 | 对话入库数 | 首条命中 | 前两条命中 |
| --- | ---: | ---: | ---: |
| [RC43 显式导入](explicit.results.json) | 546/671 | 5,291 | 6,188 |
| [RC42 显式导入](../perltqa-rc42/explicit.results.json) | 546/671 | 5,291 | 6,188 |
| [RC38 显式导入](../perltqa-rc38/README.md) | 546/671 | 5,291 | 6,188 |
| [RC37 自动写入](../perltqa-rc37/auto.results.json) | 408/671 | 4,436 | 4,770 |
| [Mem0 OSS 3.3.1 原文写入](../perltqa-rc35/mixed.results.json) | 671/671 | 4,330 | 6,068 |

## 比较范围

每人单独建库。个人资料、关系、事件和对话共用同一个检索池。根据公开记忆文件的类型识别 671 段非空对话，逐段调用 `importDialogue`，其他 1,484 条走常规写入。Mem0 使用 `infer: false` 保存 2,155 条原文，沿用 RC35 时生成的逐题排名。运行前校验排名的 SHA-256，评分后再次核对总数。双方使用同一个 512 维中文 BGE，每题最多取两个不同来源。

按人物配对重采样，首条命中率差值为 **+11.18 个百分点**，95% 区间为 [+7.52, +14.01]。前两条差值为 +1.40 个百分点，区间为 [−2.73, +4.68]。多人对话的前两条命中率仍低于 Mem0 约 10.08 个百分点，人物关系低约 7.25 个百分点。开发期间查看过题目和结果，分数适合跟踪已知题变化。

## 可复核的变化

RC42 和 RC43 都从空库开始，分八批串行运行。每版发出 8,222 次向量请求，八批首次运行均完成，没有传输错误。与 RC38 按题对照，输入、32 人的写入统计、8,593 道题的来源和排列顺序逐项相同。本轮只重跑了显式导入。普通聊天的自动写入和显式导入保留的内容不同，请勿把表中的显式导入得分用于普通聊天。

## 复现

按 [RC35 数据准备说明](../perltqa-rc35/README.md)启动本地 BGE，准备公开数据和 `dist/perlt35/mixed/mem0.json`。需要完整 Git 历史、Node.js 24、npm 11.16.0 和 Python 3.12+。运行前先构建对应的冻结包。原始题目、向量与逐题检索文件只保存在本机。

```powershell
$run = Join-Path $env:TEMP ('perlt-check-' + [guid]::NewGuid().ToString('N'))
python bench/perltqa-rc35/prepare.py mixed
foreach ($rc in 42, 43) {
  python bench/desktop-core-validation/repack.py $rc $run
  $pkg = Join-Path $run "dsh-mind-mem-plugin-0.13.0-rc.$rc.tgz"
  python bench/perltqa-rc36/run.py explicit $pkg --rc $rc --workers 1
}
python -c "import json, pathlib; a,b = [json.loads(pathlib.Path(f'dist/perlt{v}/explicit/candidate.json').read_bytes()) for v in (42,43)]; print(len(a['rows']), sum(x != y for x,y in zip(a['rows'], b['rows'])), a['stats']==b['stats'])"
```

最后一行依次显示总题数、来源排名不同的题数、写入统计是否一致。仓库只提交汇总。用 `node bench/international-rc35/scorecard.mjs` 可以离线核对各题型之和、图表数据、包散列及历史对照。
