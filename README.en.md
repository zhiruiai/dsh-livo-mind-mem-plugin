<p align="center">
  <img src="docs/mindmem-hero.png" width="100%" alt="MindMem · Long-term memory for DeepSeek Harness">
</p>

<h1 align="center">Start a new chat. Pick up where you left off.</h1>

<p align="center">
  <strong>Keep project decisions on your device. Trace answers back to what you said.</strong><br>
  Built for DeepSeek Harness · Local SQLite · Cross-session recall · Optional post-quantum key protection
</p>

<p align="center">
  <a href="#quick-start"><strong>Install MindMem</strong></a>　·　<a href="#how-it-works">Architecture</a>　·　<a href="#post-quantum-encryption">Encryption</a>　·　<a href="#benchmarks">Compare with Mem0</a>　·　<a href="docs/guide.md">Guide (ZH)</a>　·　<a href="README.md">中文</a>
</p>

**MindMem** gives [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) long-term memory. Keep separate test commands for different repositories and update them as your workflow changes. Enable private conversation history to connect clues from earlier chats. MindMem works with your existing DSH model. Basic recall needs no separate vector database.

## One radio, three clues

> **You**　What snack did the person who took my old radio bring to the weekend swap meet?
>
> **DSH + MindMem**　Coconut pastries.

No single message mentioned both the radio and the pastries. Here are the three records that made the answer possible, translated from Chinese.

| Recalled history | Clue |
| --- | --- |
| At the weekend swap meet, Mo took my old radio and Kui took the fan. | Radio → **Mo** |
| Everyone used stickers as name tags. Kui had a morning glory and Mo had a dandelion. | Mo → **Dandelion** |
| The stickers on the snack plates showed who brought each snack. The coconut pastries had a dandelion, the chestnut cakes a morning glory. | Dandelion → **Coconut pastries** |

This was [question AP18 in a blinded DSH evaluation](docs/dsh-ap-aq.md#一题找齐一题漏掉). With the top five records from Mem0, the same model missed the last two clues and abstained. Across **16 questions linking different memories**, GLM5.3flash answered **11 correctly with MindMem** and **5 with Mem0**.

## Quick start

**1. Install the stable release.** Enable custom plugin indexes in DSH, then add the following URL under Discover. Search for **MindMem** and verify the author `zhiruiai` and version `1.0.0`. The project maintains this index.

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

**2. Save a project decision.** In a test workspace, send these lines one at a time in a DSH session that supports native commands. The second line updates the first.

```text
/mindmem set test = npm test
/mindmem set test = pnpm test
```

**3. Ask again in a new session.** Keep the same user, profile, working directory and role.

```text
/mindmem get test
```

You should see **`pnpm test`**. These commands need no model key and do not run your tests. Web and RPC sessions without a stable identity are isolated by default. See [single-user Web setup](docs/guide.md#让单人-web-profile-跨会话共用记忆).

[Download v1.0.0](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0) · [Try a temporary profile](docs/guide.md#在临时环境中试用) · [Build from source](docs/guide.md#从源码打包) · [Enable Chinese semantic recall](docs/guide.md#启用中文语义检索和原话回查)

## How it works

![A DSH session writes state and sources to local SQLite. Recall selects evidence within scope. The DSH model answers. Hybrid key protection is optional.](docs/mindmem-architecture.png)

| When you… | MindMem can… |
| --- | --- |
| **Switch repositories** | Return `pnpm test` in the frontend and `pytest -q` in the backend. [Workspace example](docs/guide.md#给不同项目保存各自的测试命令) |
| **Change a decision** | Track the current value separately from its sources. Check for corrections, withdrawals and expiration before reuse. [Update a preference](docs/guide.md#用中文管理约定) |
| **Revisit a discussion** | Preserve speaker labels so a colleague’s “I” stays attributed to that colleague. [Import a conversation](docs/guide.md#导入一段有署名的对话) |
| **Ask an indirect question** | Follow names, objects and events across eligible private records and pass the evidence to your model in chronological order. [Configure recall](docs/guide.md#在中文私聊中复核跨记录线索) |
| **Repeat a workflow** | Add a check to the step that failed. After you report two successful trials, you can adopt the check or roll it back. [Try workflow memory](docs/guide.md#试用流程记忆) (source candidate, opt-in). |

<details>
<summary><strong>Developer view · From messages to evidence</strong></summary>

```mermaid
flowchart TD
    A["DSH message"] --> B["Identify user, workspace and role"]
    B --> C["Check what can be stored"]
    C --> D[("SQLite · Current state and sources")]
    C -->|Opt-in history| E[("SQLite · Private conversation records")]
    B --> F["Read visible records"]
    D --> F
    E --> F
    F --> G["Select state and follow sources"]
    F -. Optional .-> H["Semantic search"]
    H --> G
    G --> I["Recheck permissions, corrections, withdrawals and expiry"]
    I --> J["Fit evidence to the context budget"]
    J --> K["Answer with the DSH model"]
```

The two storage nodes represent records in the same database. Native commands can access fields directly. Semantic candidates are evidence for the reader to assess. They cannot certify an answer on their own.

[DSH integration](src/harness) · [Storage](src/memory) · [Retrieval](src/retrieval) · [Answer checks](src/answer) · [Design](DESIGN.md)

</details>

This independent TypeScript implementation draws on the Livo team's [MindMem paper](https://arxiv.org/abs/2611.16223). It links state to prior conversations and retrieves evidence for the current request. It uses the host model and does not reproduce the paper's trained selector. [Authors' repository](https://github.com/jiazhicheng7-ctrl/MindMem) · [Implementation notes](docs/livo-evidence.md)

## Post-quantum encryption

**Store memories on your device and take an encrypted backup to your next one.** The current Windows x64 and [Linux x64](docs/linux-encryption.md) source supports four storage modes.

| Mode | SQLite storage | Access and recovery |
| --- | --- | --- |
| `off` · default | Plaintext | Controlled by file permissions |
| `local` | AES-256 encrypted pages with per-page authentication | Windows DPAPI, Linux Secret Service or systemd credentials |
| `pq` | The same page encryption, with hybrid X25519 + [ML-KEM-768](https://csrc.nist.gov/pubs/fips/203/final) key protection | Encrypted backups and an offline recovery key for migration |
| [`vault`](docs/privacy-encryption.md#保险库) | Hybrid key protection with an additional passphrase | Device credential plus passphrase, a separately protected recovery key and a five-minute idle lock |

**[Dual stores](docs/privacy-encryption.md#双库协同)** pair a `local` or `pq` store with an independent `vaultPath`. Project preferences can be remembered and recalled while the vault stays locked. The private launcher routes recognized personal fields locally before the DSH inbox. For other sensitive data use `/mindmem vault set` explicitly. Rules can miss unlabeled information.

See the [Windows dual-store startup measurements and optional DSH patches](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/blob/main/patches/dsh-app-boot/RESULTS.md) (Chinese). Host patches require a separate installation. Full-process P95 overhead remains above 50 ms.

Standalone vault mode disables automatic capture and model injection. Only local headless output can display private values. DSH command history and Web receive status receipts. Use Node.js 24.7+ and a build containing [the private launcher](scripts/vault.mjs).

Hybrid key unwrapping happens when a connection opens. Reads and writes reuse the connection. In a single-process Windows x64 test, P95 database open time was **34.35 ms** in `pq` mode, **2.31 ms** above `local`. This measures database opening only. [Method and concurrency results](docs/encryption-results.md)

> [!IMPORTANT]
> Encryption is off by default. **Stable v1.0.0 does not include it.** Use a preview build with native dependencies. [Linux setup and tests](docs/linux-encryption.md) · [Create an encrypted store](docs/privacy-encryption.md#新建与启用) · [Migrate existing data](docs/privacy-encryption.md#切换模式与更换密钥) · [Backup and recovery](docs/privacy-encryption.md#独立备份与恢复)

## Benchmarks

### Final answers in real DSH sessions

**MindMem led Mem0 OSS in raw mode on both models across two fresh cohorts.** Each had 400 synthetic Chinese records and 24 questions. Both systems used the same reader, questions and output limits. Two independent blinded AI reviews agreed on all 288 answers.

| Reader | Memory system | Cohort AP | Cohort AQ | First-answer accuracy |
| --- | --- | ---: | ---: | ---: |
| qwen 3.5 27B | **MindMem** | **10/24** | **11/24** | **43.8%** |
| qwen 3.5 27B | Mem0 Top 5 | 7/24 | 5/24 | 25.0% |
| GLM5.3flash | **MindMem** | **19/24** | **19/24** | **79.2%** |
| GLM5.3flash | Mem0 Top 5 | 18/24 | 17/24 | 72.9% |

This compares development commit `4161183` with Mem0 OSS 3.3.1 using `infer=false`. With GLM5.3flash, MindMem got six more cross-memory questions right and three fewer numerical and temporal questions right in total. This small evaluation describes one configuration. [Scores, costs and limitations](docs/dsh-ap-aq.md) · [Earlier rounds where Mem0 led](bench/v21/README.md)

### Chinese source retrieval

On 8,593 public [PerLTQA](https://aclanthology.org/2024.sighan-1.18/) questions, MindMem RC8 ranked the annotated source first **5,566** times versus **4,330** for Mem0 raw mode, or **64.77% vs. 50.39%**. This measures retrieval. Developers had seen the questions, and the comparison used previously recorded Mem0 rankings. Mem0 led on top-two retrieval for multi-party dialogue. [Method](bench/v14/README.md) · [Raw statistics](bench/v14/perltqa/summary.json)

[Small local model](docs/dsh-zh-48.md) · [LongMemEval and LoCoMo](bench/international-rc35/README.md) · [Benchmark archive](BENCHMARKS.md)

## Privacy and deletion

- **Version.** The index installs [v1.0.0](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/tag/v1.0.0). The source preview is `1.1.0-rc.17` and requires Node.js 24 or later. The new evaluation and encryption features refer to development builds.
- **Storage.** The default database is `mind-mem/memory.sqlite` under the active profile. Existing plaintext databases require explicit migration. Manage the original file separately and store the recovery key away from the backup.
- **Model access.** Remote models may receive selected history. Embedding services may receive queries and candidate records. For fully local processing, use a local model and disable semantic search or use a local embedding service.

> [!WARNING]
> By default, `/mindmem forget test` deletes the field and fields from the same source. It also clears **all quotations and episodes** recorded for the current user and role up to that point, including unrelated topics. Manage DSH logs and separate backups independently. [Retention options](docs/guide.md#保留无关字段的原话) · [Operations](OPERATIONS.md)

## Help improve recall

Did the assistant forget a decision, mix up two people or miscalculate a date? [Share a minimal example](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues/new) with fictional messages, the follow-up question and the expected answer. Keep real conversations, credentials and databases private.

[Guide](docs/guide.md) · [Design](DESIGN.md) · [Icon set](docs/icons/README.md) · [CI](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml)

## License

Since `0.13.0-rc.46`, MindMem has used the source-available **[MITNC-1.0 · MIT + NO CLAUDE](LICENSE)** license. Section 2 excludes specific parties. Review the full terms before using, modifying or distributing the project. Earlier MIT releases and third-party dependencies retain their respective licenses. [License source](https://github.com/the-shop/mitnc)
