# PerLTQA 中文混合检索复测

沿用 [RC35 混合协议](../perltqa-rc35/mixed.protocol.json) 的 32 人、2,155 个非空来源、8,593 道原题和全部标注。每个人的资料、关系、事件与对话一起检索。此次改动针对上一轮暴露的整段对话写入缺口，属于公开回归测试。结果只衡量证据来源命中率，无法据此判断 DSH 的最终回答质量。

| 运行方式 | 保存的来源 | 首条命中 | 前两条命中 |
| --- | ---: | ---: | ---: |
| [RC36 自动写入](auto.results.json) | 1,472 | 4,397（51.17%） | 4,716（54.88%） |
| [RC36 显式导入](explicit.results.json) | 1,880 | 4,958（57.70%） | 5,719（66.55%） |
| Mem0 OSS 原文模式 | 2,155 | 4,330（50.39%） | 6,068（70.62%） |

显式导入时，RC36 首条比 Mem0 多命中 628 题，差值为 +7.31 个百分点，95% 区间为 ［+3.89，+10.04］。前两条少命中 349 题，差值为 −4.06 个百分点，区间为 ［−8.21，−0.57］。自动写入时，RC36 的逐题来源及排序与 RC35 完全一致。

| 题型 | 题数 | 显式导入首条 | Mem0 首条 | 显式导入前两条 | Mem0 前两条 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 个人资料 | 357 | 323 | 305 | 331 | 320 |
| 社会关系 | 897 | 639 | 635 | 724 | 786 |
| 事件 | 4,501 | 3,064 | 2,392 | 3,560 | 3,212 |
| 对话 | 2,838 | 932 | 998 | 1,104 | 1,750 |

显式导入保存了 671 段非空对话中的 408 段，自动写入保存了 0 段。2,838 道对话题中有 1,657 道的标注来源出现在显式导入后的观察记录里。所有未保存来源对应的题目仍计入分母。引入对话后，事件题的首条命中从 3,438 降至 3,064，前两条从 3,652 降至 3,560。

## 入库和排序各影响了多少题？

- **来源缺失**　1,181 道对话题在库里找不到任何标注来源。其中 742 道，Mem0 在前两条中命中了来源。整段对话只要有一行不符合导入规则，整段都不会保存。放宽规则也可能把引文里的请求误当成用户指令。
- **排序变化**　事件题中，389 道从首条命中变为未命中，另有 15 道正好相反。前者有 373 道的首位换成了导入的对话。只看净变化会漏掉这些排名变动。

以上分析在评分后进行，未改变题目、检索或评分规则。两类问题需要分别检查来源覆盖和候选排序。

<details>
<summary>核对这三个计数，预期输出 389、373、742</summary>

按下方复现步骤生成两组结果后，在仓库根目录用 Python 运行。

```python
import json
from pathlib import Path

def load(name):
    return json.loads(Path("dist/perlt36", name + ".json").read_bytes())

old, new, mem0 = map(load, ["auto/candidate", "explicit/candidate", "explicit/mem0"])
gold = load("explicit/gold")
dialogues = set(load("explicit/protocol")["importDialogueIds"])
seen = {i for person in new["stats"] for i in person["observationIds"]}
lost = []
missing = 0
for a, b, m in zip(old["rows"], new["rows"], mem0["rows"], strict=True):
    key = a["key"]
    assert key == b["key"] == m["key"]
    target = set(gold[key])
    if "#events-" in key and target.intersection(a["ids"][:1]) and not target.intersection(b["ids"][:1]):
        lost.append(b["ids"])
    if "#dialogues-" in key and not target & seen and target.intersection(m["ids"][:2]):
        missing += 1
print(len(lost), sum(bool(dialogues.intersection(ids[:1])) for ids in lost), missing)
```

</details>

## 两种写入方式

- 自动写入沿用原有记忆筛选和写入路径。
- 显式导入按官方 `perltmem.json` 的 `dialogues.contents` 识别 671 段非空对话，仅这些记录调用 `engine.importDialogue(input)`。每段保留整段原文、时间、来源编号和写入顺序。其他来源仍走自动写入。对话类型来自记忆文件，检索时两组都只收到问题正文。

[运行脚本](run.py) 验证原始记忆与转换后输入的 SHA-256。两组从空库写入，按人隔离，使用同一 512 维中文 BGE，每题最多两条来源。按 [原检索程序](../cmrc-holdout-v3/run.mjs) 运行 8 个四人组，用 `listObservations(..., 'passage')` 核对来源覆盖。每组都检查输入、人员顺序、题目顺序和向量传输。对照直接复用 [上轮 Mem0 OSS 3.3.1 原文模式](../perltqa-rc35/mixed.results.json) 的逐题排名，并校验所有来源及次序的摘要。评分时对人物配对重采样 10,000 次，给出相对 Mem0 的 95% 区间。

## 复现

沿用 [RC35 环境和混合检索产物](../perltqa-rc35/README.md)，包括本地 `dist/perlt35/mixed/mem0.json` 和 19872 端口的 BGE 服务。需要时先按上轮说明重建混合检索产物。脚本会校验冻结版本的完整安装包，重新打包主分支会得到不同摘要。请用完整 Git 历史，在仓库根目录按以下命令复刻。

```powershell
$run = Join-Path $env:TEMP ('perlt36-' + [guid]::NewGuid().ToString('N'))
python bench/desktop-core-validation/repack.py 36 $run
$archive = Join-Path $run 'dsh-mind-mem-plugin-0.13.0-rc.36.tgz'
python bench/perltqa-rc35/prepare.py mixed
python bench/perltqa-rc36/run.py auto $archive --workers 2
python bench/perltqa-rc36/run.py explicit $archive --workers 1
```

首次运行时，两种写入方式共用本地 BGE，并发达到 8 组后出现向量请求异常。降低并发后按组重跑，所有存在传输异常的批次都排除在计分之外。上面的复现命令采用降低后的并发数。中断后可追加 `--resume`，程序会核对分组输入、协议、包摘要、顺序和传输计数，仅复用全部通过校验的完整批次。

两次的原始结果分别保存到 `dist/perlt36/auto` 和 `dist/perlt36/explicit`，两次使用相同评分程序，保留 RC35 原报告。
