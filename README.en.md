<h1 align="center">
  <img src="docs/mindmem-banner.svg" width="960" alt="MindMem · Local long-term memory for DeepSeek Harness">
</h1>

<p align="center">
  <strong>Start a new chat in DeepSeek Harness. Pick up where you left off.</strong><br>
  Cross-session recall · Local SQLite storage · Optional post-quantum key protection (Windows x64 preview)
</p>

<p align="center">
  <a href="#quick-start"><strong>Install</strong></a> · <a href="#post-quantum-encryption">Post-quantum encryption</a> · <a href="#benchmarks">Compare with Mem0</a> · <a href="docs/guide.md">Guide (ZH)</a> · <a href="README.md">中文</a>
</p>

**MindMem** helps [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) connect details across conversations. It works with your existing model in English and Chinese, with no separate vector database required. [Stable release v1.0.0](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0) · [MITNC-1.0 · NO CLAUDE](#license)

**MindMem outperformed Mem0 OSS in raw mode on two Chinese evaluations.**

| Evaluation | MindMem | Mem0 OSS 3.3.1 | Difference |
| --- | ---: | ---: | ---: |
| [PerLTQA retrieval](#benchmarks) · 8,593 questions, RC8 | **64.77%** | 50.39% | **1,236** more first-place hits |
| [Cross-session answers in DSH](docs/dsh-zh-48.md) · 48 previously seen questions, RC17 | **22/48** | 15/48 | **7** more correct answers |

Both comparisons use previously recorded Mem0 results on the same questions. Retrieval measures the first source returned. The DSH test scores the final answer. [Mem0 led on a separate round of fresh questions.](bench/v21/README.md)

## Post-quantum encryption

**Keep memories on your device and take an encrypted backup with you.** In the Windows x64 preview, `pq` uses a hybrid of [ML-KEM-768](https://csrc.nist.gov/pubs/fips/203/final) and X25519 to protect database and backup keys. For a single device, `local` also encrypts the database.

- **Everyday use.** Both modes encrypt SQLite pages with AES-256-CBC and authenticate each page with HMAC. In `pq` mode, MindMem unwraps the key when it opens a connection. Reads and writes reuse that connection without extra model calls.
- **Recovery on another PC.** Your Windows account unlocks the local database. With `pq`, store the recovery private key offline, separate from the backup. Restore with the latest checkpoint and a trusted receipt.
- **Measured overhead.** In a single-process DSH test of a Windows x64 offline build, p95 database open time was **34.35 ms** in `pq` mode, **2.31 ms** above `local`. This measures only database opening. [See the setup, concurrency and I/O results (ZH).](docs/encryption-results.md)

> [!IMPORTANT]
> **Encryption is off by default and is unavailable in v1.0.0.** Existing plaintext databases require explicit migration. The original file remains on disk. Encryption covers data at rest in the database and encrypted backups. Manage DSH chat logs and messages sent to models separately.

[Create an encrypted database](docs/privacy-encryption.md#新建与启用) · [Migrate or switch modes](docs/privacy-encryption.md#切换模式与更换密钥) · [Back up and restore](docs/privacy-encryption.md#独立备份与恢复) (ZH)

## Three chats and a box of tea

> **First chat**　I gave my balcony plants to the neighbors. Auntie Fang got the osmanthus and Uncle Wu got the jasmine.<br>
> **Second chat**　A neighbor gave me a box of tea. It was the one who took the osmanthus.<br>
> **New chat**　Who gave me the tea?
>
> **DSH**　Auntie Fang

You never said “Auntie Fang gave me tea.” MindMem retrieved both messages and passed them to the model in chronological order. The name was in one chat, the gift in another.

This is a translation of one successful Chinese test case using RC45 in DSH. [See the exact inputs and both answers](docs/rc45-results.md#一盒茶的原始记录) · [Try a time calculation across chats](docs/guide.md#试试跨会话计算)

## What would you like your assistant to remember?

- **Which test command goes with which project?** The frontend just moved to `pnpm test`. The API still uses `pytest -q`. Look up the same field in each working directory and get [the right command for each](docs/guide.md#给不同项目保存各自的测试命令).
- **What did you finally decide?** Weekly reports moved to Thursday? Send `memory set report_day = Thursday`. Next time, `memory get report_day` gives you the updated schedule. [See the Chinese commands](docs/guide.md#用中文管理约定).
- **Who said what in the meeting?** [Import a transcript with speaker names](docs/guide.md#导入一段有署名的对话) to retrieve a question alongside its reply. A colleague’s “I” stays attached to their words and out of your personal profile.

## Quick start

Enable custom plugin indexes in DSH. Add this author-maintained URL on the discovery page. Search for **MindMem**, verify the author is `zhiruiai` and the version is `1.0.0`, and install it in your chosen profile.

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

Send these lines one at a time in a session with native commands enabled. Expect **`pnpm test`** on the last line. This example requires no model key and never executes the stored commands.

```text
/mindmem set test = npm test
/mindmem set test = pnpm test
/mindmem get test
```

Web sessions are isolated by default. For memory across chats on your own device, see the [single-user Web configuration](docs/guide.md#让单人-web-profile-跨会话共用记忆).

[Release downloads and checksums](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0) · [Temporary setup for Bash or PowerShell](docs/guide.md#在临时环境中试用) · [Local Chinese embeddings and dialogue recall](docs/guide.md#启用中文语义检索和原话回查) · [Package from source](docs/guide.md#从源码打包)

## Benchmarks

### Chinese source retrieval

Across 8,593 Chinese questions in [PerLTQA](https://aclanthology.org/2024.sighan-1.18/), MindMem ranked the reference first **5,566** times, compared with **4,330** for Mem0 in raw mode. Event questions accounted for 935 of the additional hits. Mem0 still led on Hit@2 for multi-speaker dialogue.

| Chinese retrieval | MindMem 1.1 RC8 automatic writes | Mem0 OSS 3.3.1 raw writes |
| --- | ---: | ---: |
| Hit@1 · 4,501 event questions | **73.92%** | 53.14% |
| Hit@1 · all 8,593 questions | **64.77%** | 50.39% |
| Hit@2 · all questions | **74.69%** | 70.62% |
| Hit@2 · 2,838 dialogue questions | 58.25% | **61.66%** |

Both used the same local BGE model. The comparison reused verified Mem0 rankings with `infer: false`. The public questions were visible during development. The overall Hit@1 gap was **14.38 percentage points** with a 95% paired bootstrap interval of 10.67 to 17.26 points across people. The Hit@2 interval includes zero.

[RC8 methodology (ZH)](bench/v14/README.md) · [Retrieval data](bench/v14/perltqa/summary.json)

### Cross-session answers in DSH

“Which dish of mine does the person who took my graduation photo like best?” Three memories connect the photographer to a college roommate, the roommate to a name, and the name to a favorite dish. DSH answered **sweet and sour ribs**.

On 48 previously seen Chinese questions, the RC17 development build answered **45.8%** correctly, compared with **31.3%** for Mem0 OSS in raw mode. MindMem scored **15/24 vs. 11/24** on linking records and **7/24 vs. 4/24** on quantities and time. Both used one call to the same local Qwen2.5-1.5B reader per question. This small regression set cannot establish a general advantage on unseen questions. [Per-question scores and comparison conditions (ZH)](docs/dsh-zh-48.md)

### Can the reader find both facts in an archive of 88 entries?

**How much did it cost to store two large bags?** One chat recorded the drop-off at 7:30 am and pickup at 4:30 pm. Another gave the price per bag, ¥15 for the first six hours and ¥4 for each extra hour. The total was **2 × (15 + 3 × 4) = ¥54**. RC16 found the price list and a small-bag rate, missed the times and answered “I don't know.” Mem0 verbatim got it right.

| First answers in DSH · 32 fresh questions per trial | MindMem | Mem0 verbatim | Mem0 extraction |
| --- | ---: | ---: | ---: |
| [Trial 1 · RC14](bench/v19/README.md) | 22/32 | **27/32** | 17/32 |
| [Trial 2 · RC15](bench/v20/README.md) | **22/32** | **22/32** | 5/32 |
| [Trial 3 · RC16](bench/v21/README.md) | 23/32 | **27/32** | 14/32 |
| Trial 3 · quantities | 8/12 | **12/12** | 4/12 |
| Time | **7/8** | **7/8** | 1/8 |
| People | 2/6 | **4/6** | 3/6 |
| Correct abstentions | **6/6** | 4/6 | **6/6** |

Each trial used a fresh synthetic archive of 88 statements and 32 Chinese questions. We locked the questions, plugin archive and first responses in stages. All three arms used the same local Qwen3 4B reader in DeepSeek Harness. Mem0 OSS 3.3.1 returned four items per query and used Qwen2.5 1.5B for extraction. These are project-authored trials, scored separately.

**RC16 correctly abstained on all six underspecified questions and trailed Mem0 verbatim by four on quantities.** In the third trial both supporting quotes reached the reader on 19 of 26 answerable questions. It answered 17 of those correctly and missed all seven others. Two independent AI reviewers agreed with the program on all 96 anonymized first answers in this trial.

**Write cost on the same 88 statements.** Output fell from 8,692 tokens in RC15 to 5,558 in RC16 while language model calls rose from 121 to 123. Three host replies hit the length limit in RC15 and none did in RC16. These figures don't establish a billing reduction.

[Read the answers](bench/v21/dsh/stress.json) · [Review failures and model usage](bench/v21/README.md) · [Verify offline](bench/v21/verify.mjs)

### Can two memories answer one question?

A gardener named Qian Bo grows loofahs. In a later session, you mention lending a ladder to the neighbor growing loofahs. Asked who borrowed it, MindMem answered **Qian Bo** in a real DSH session.

| First answers in Chinese · local Qwen3-4B | MindMem | Mem0 raw | Mem0 extraction |
| --- | ---: | ---: | ---: |
| First unseen set · RC8 | 7/24 | 8/24 | 7/24 |
| Independent set · RC9 | **13/24** | 10/24 | 7/24 |
| Answerable subset · RC9 | **7/18** | 4/18 | 2/18 |

**How much did the format matter?** All four of RC9’s exclusive wins against Mem0 raw had the correct conclusion in a longer Mem0 reply. Mem0 raw did better on content alone. [Inspect the individual answers](bench/v14/README.md).

### Payment time or ticket confirmation?

You paid for a ticket at 08:58, received confirmation at 09:07 and paid for a second ticket at 09:31. Your notes also mention a ticket you bought for your sister yesterday. Asked in a fresh DSH session how far apart today's two payments were, MindMem answered **33 minutes**. On this set of 16 new Chinese questions, it scored **4/4** on time calculations and **4/4** on questions about people.

| First DSH answer · explanations allowed, final conclusion graded | MindMem | Mem0 verbatim | Mem0 extraction |
| --- | ---: | ---: | ---: |
| [RC11 · First set](bench/v16/README.md) | **13/16** | 12/16 | 5/16 |
| [RC12 · Independent confirmation](bench/v17/README.md) | 11/16 | **13/16** | 7/16 |
| [RC13 · Third set](bench/v18/README.md) | **13/16** | 12/16 | 5/16 |
| Answerable questions · RC13 | **10/12** | **10/12** | 4/12 |
| Correct abstentions · RC13 | **3/4** | 2/4 | 1/4 |

**The one-point margin came from a correct abstention.** RC13 tied Mem0 verbatim on answerable questions and trailed on quantities, 2/4 to 3/4. Two MindMem answers and one verbatim answer hit the token cap and counted as misses. Two independent blinded AI reviewers agreed with the scoring program on all 48 answers. The three trials used different, small, project-authored sets. The results do not establish a consistent lead.

[Inspect all answers](bench/v18/dsh/stress.json) · [Read the blind reviews and error analysis](bench/v18/README.md) · [Check model usage and scoring](bench/v18/dsh/README.md)

[Previous answers and methodology](bench/v13/README.md) · [Earlier latency checks](docs/rc45-results.md) · [LongMemEval and LoCoMo](bench/international-rc35/README.md) · [Benchmark archive](BENCHMARKS.md)

## How it works

**Current facts and original conversations serve different purposes.** The [memory store](src/memory) tracks each fact, its timestamp and its source. Enable conversation capture to preserve original wording too. The [retriever](src/retrieval) checks identity, workspace and role before passing relevant evidence to DSH.

This independent TypeScript implementation adapts selected ideas from the [MindMem paper by the Livo team](https://arxiv.org/abs/2611.16223) and uses the host model. [Authors’ repository](https://github.com/jiazhicheng7-ctrl/MindMem) · [Design notes](DESIGN.md)

## Privacy and deletion

[MindMem v1.0.0](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0) passed 562 automated tests and CLI and Web checks on DSH `0.2.2-rc.1` and `0.2.2-rc.5`. [Test backup and recovery](OPERATIONS.md) on the target volumes before deploying.

- **Local storage**　The default `off` mode stores `mind-mem/memory.sqlite` and standard backups in plaintext. Restrict file access and assign separate identities to different Web or RPC users. The Windows x64 preview offers [local encryption and post-quantum key protection](#post-quantum-encryption).
- **Model access**　Remote models and embedding services may receive queries and selected excerpts. For fully local processing, use a local answering model and either local embeddings or no vector search.

> [!WARNING]
> By default, `/mindmem forget test` also removes fields from the same source and clears **all dialogue excerpts and episodes stored up to that point for the current user and role**, including unrelated topics. Manage DSH logs and independent backups separately.

**Source preview · `1.1.0-rc.17`** Suppose you started with 30 boards, picked up 8 more, used 6 and gave away 5. Two messages could leave out a change. With conversation capture enabled in a private session, MindMem can bring up to four relevant statements about the same stock into the answer. [How it works](docs/livo-evidence.md) · [DSH evaluation and individual answers](bench/v18/README.md)

The preview also handles split costs, batch inventory, visit durations and weekly duty assignments. It can [retain independently sourced profile quotes](docs/guide.md#保留无关字段的原话) on request. The plugin index still installs stable `1.0.0` by default.

[Chinese DSH results and individual answers](bench/v11/README.md) · RC2 scored 13/24 and 19/36 on development replays. On 16 fresh questions it matched stable and the Mem0 raw-write baseline, passing only the four abstention cases. RC3 tightens attribution across events and role changes.

## Help improve recall

Found something your assistant should have remembered? [Share a small example](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues/new) with the earlier messages, your follow-up question and the answer you expected. Use fictional names and projects. Remove all credentials.

## License

Starting with `0.13.0-rc.46`, MindMem uses the **[MITNC-1.0 (MIT + NO CLAUDE)](LICENSE)** source-available license. Previously published MIT releases keep their original terms. Third-party dependencies and datasets retain their own licenses.

- **Exclusions**　Section 2 grants no rights to Anthropic, its affiliates or other excluded parties, including Claude and Claude Code when operating for their benefit.
- **Independent users**　Eligible individuals and businesses may use, modify, distribute and sell the work under these terms. They may choose tools for their own independent purposes. This grants Anthropic no rights to retain the work or use it for training or evaluation.
- **Redistribution**　Keep the copyright notice, permission notice and Section 2. Derivative works must also comply with Section 2. See [LICENSE](LICENSE) for the full terms.

[License source](https://github.com/the-shop/mitnc) · [CI](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml) · [Icon set](docs/icons/README.md) · [Issues](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)
