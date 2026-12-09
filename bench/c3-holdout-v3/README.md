# 第三轮中文本地独立问答对照

C³-D 使用作者公开的 test 原题、对话和标签。按对话 ID 以及去除空白的整段发言排除前两轮 160 个场景，取新种子下 128 个互异场景，每场取一道由哈希确定的原题。种子、检索预算、阅读器和评分方法在候选模型冻结之前固定。输入及金标的 SHA-256 保存在 [协议清单](protocol.json)。[作者数据](https://github.com/nlpdata/c3)

每场对话单独写入，保留原始发言顺序和说话人标注。只用题干检索，选项不进入召回。读者看完整题目与最多两条引文，每条至多 160 个 Unicode 字符。闭卷、DSH rc.2、候选包与 Mem0 OSS 3.3.1 原文写入模式共享单槽 CPU Qwen2.5-1.5B-Instruct Q5_K_M、本地中文 BGE 和提示模板。额外的简单对照按原文顺序提供末两条发言，条数和字符上限相同。该对照可衡量短会话上保留近期上下文的效果。长时间跨度的记忆、跨会话检索和多人权限有不同要求。

每个问答请求的完整内容和固定参数生成 SHA-256，相同请求共享输出。场景级准确率按官方选项标签精确匹配，配对结果使用双侧精确 McNemar 检验，并按独立对话配对重采样一万次求 95% 百分位区间。检索的本地向量请求若发生传输错误，该次检索运行作废。

原始运行使用 Node.js 24.18.0 和 Python 3.12.10。先在 bench 目录执行 `npm ci`，再从项目根目录执行以下命令。`$modelDir` 包含 BGE 模型及 tokenizer，`$readerGguf` 指向 Qwen2.5-1.5B-Instruct Q5_K_M。前两条命令分别在两个终端持续运行；阅读器使用 llama.cpp b13045。同一实验目录同一时间仅运行一条 reader 命令。候选安装包与哈希在复跑时传入。

| 文件 | 本次 SHA-256 |
|---|---|
| BGE bge.onnx | `15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc` |
| BGE tokenizer.json | `48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26` |
| Qwen GGUF | `b46661073c18e5b56a41fa320975f866a00def1ff08feef4718e013258896f8c` |
| 本机 Windows llama-server.exe | `62f913fb4203d39de5a618d5c72e3d0b1d88e7d22cf707a7bfd26e5f4cd45b79` |

```powershell
node bench/embeddings.mjs $modelDir 19872
llama-server -m $readerGguf --host 127.0.0.1 --port 19942 -a qwen-1.5b --device none -ngl 0 --no-op-offload --no-kv-offload -c 8192 -np 1 --threads 6 --threads-batch 8 --no-cont-batching --no-cache-prompt --cache-ram 0 --seed 42 --log-disable

python bench/c3-holdout-v3/prepare.py
node bench/c3-holdout-v3/retrieve.mjs release dist/dsh-mind-mem-plugin-0.13.0-rc.2.tgz 24f8af1d12520493a92f09152b11403b30988edac46c7efc1d99a0e575763b22
node bench/c3-holdout-v3/retrieve.mjs mem0
node bench/c3-holdout-v3/recent.mjs
node bench/c3-holdout-v3/retrieve.mjs candidate $candidateArchive $candidateSha
node bench/c3-holdout-v3/reader.mjs closed release mem0 recent candidate
python bench/c3-holdout-v3/score.py
```
