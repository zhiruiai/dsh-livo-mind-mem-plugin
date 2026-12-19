# PerLTQA 中文检索回归

沿用 [RC35 全量混合协议](../perltqa-rc35/mixed.protocol.json)。32 人各用独立记忆库，个人资料、社会关系、事件和对话共同参与检索。每次只给出一道原题，按官方 `Reference Memory` 检查返回的前一个和前两个不同来源。全部 8,593 题都计分，包括 5 道对应空对话的题。这是公开已知题的证据排序回归，未测量 DSH 最终回答。

显式导入时，根据原始文件的来源类型，将 671 段非空对话逐段交给 `importDialogue`，其余 1,484 条来源走常规写入。对照使用 [RC35 保存的 Mem0 OSS 3.3.1 原文排名](../perltqa-rc35/mixed.results.json)，逐题结果的 SHA-256 已校验。Mem0 关闭自动抽取，写入全部 2,155 条来源。双方使用相同的 512 维中文 BGE 模型。

## 与 Mem0 的差距

| 版本及写入方式 | 对话入库 | 首条命中 | 前两条命中 |
| --- | ---: | ---: | ---: |
| [RC38 显式导入](explicit.results.json) | 546 | 5,291（61.57%） | 6,188（72.01%） |
| [RC37 显式导入](../perltqa-rc37/explicit.results.json) | 546 | 5,291（61.57%） | 6,188（72.01%） |
| [Mem0 OSS 原文模式](../perltqa-rc35/mixed.results.json) | 671 | 4,330（50.39%） | 6,068（70.62%） |

RC38 显式导入的首条比 Mem0 多命中 961 题，差值为 +11.18 个百分点，95% 区间为［+7.52，+14.01］。前两条多命中 120 题，差值为 +1.40 个百分点，区间为［−2.73，+4.68］，还不能确认前两条稳定领先。沿用 [RC35 评分程序](../perltqa-rc35/score.py)，按人配对、有放回抽样 10,000 次，随机种子为 `20261212`。

首条优势主要来自事件题，4,501 题中比 Mem0 多命中 984 题。对话题的前两条命中率为 51.59%，落后 Mem0 10.08 个百分点。2,838 道对话题中，有 590 题的标注来源没有入库，另有 784 题的来源已经入库但没排进前两条。社会关系题的前两条也落后 7.25 个百分点。

这轮只复测了显式导入。[RC37 自动写入](../perltqa-rc37/auto.results.json) 在同一协议下的首条和前两条命中率分别为 51.62% 和 55.51%，RC38 自动写入未测。

## 逐题核验

RC38 从空库重新写入并检索，按每批 4 人串行执行，8 批首次运行均通过。8,222 次向量请求均未报告传输异常。与 RC37 显式导入对照，32 人的写入统计、入库来源列表以及 8,593 题的来源标识和排序逐项一致。两份报告的 `arms.candidate.rows_sha256` 相同。

## 复现

先按 [RC35 说明](../perltqa-rc35/README.md) 准备中文 BGE 服务和 `dist/perlt35/mixed/mem0.json`。从完整 Git 历史使用 Node.js 24、npm 11.16.0 和 Python 3.12+ 重建提交 `2dae9d264563ac4249a3ccc31001ce3ba85bda49` 对应的安装包。运行脚本会核对包的 SHA-256。

```powershell
$run = Join-Path $PWD "dist/perlt38/repack-$([guid]::NewGuid())"
python bench/desktop-core-validation/repack.py 38 $run
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.38.tgz'
python bench/perltqa-rc35/prepare.py mixed
python bench/perltqa-rc36/run.py explicit $archive --rc 38 --workers 1
```

逐题结果保存在 `dist/perlt38/explicit/candidate.json`。如已按 [RC37 说明](../perltqa-rc37/README.md) 生成对应文件，可从仓库根目录直接比较两次的输入、逐题来源及顺序、逐人写入情况。

```powershell
python -c "import json, pathlib; a,b = [json.loads(pathlib.Path(f'dist/perlt{v}/explicit/candidate.json').read_bytes()) for v in (37,38)]; assert len(a['rows']) == 8593 and all(a[k] == b[k] for k in ('inputs','rows','stats'))"
```
