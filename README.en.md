<p align="center">
  <img src="docs/mindmem.svg" width="88" height="88" alt="MindMem">
</p>

<h1 align="center">MindMem</h1>

<p align="center">
  <strong>Pick up where you left off.</strong><br>
  Local long-term memory for DeepSeek Harness
</p>

<p align="center">
  <a href="https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml"><img alt="DSH integration" src="https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml/badge.svg?branch=main"></a>
  <a href="src/harness/plugin.ts"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white"></a>
  <a href="OPERATIONS.md"><img alt="Local SQLite" src="https://img.shields.io/badge/SQLite-local-087f78?logo=sqlite&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-0a1e2c"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> · <a href="#benchmarks">Benchmarks</a> · <a href="#privacy-and-deletion">Privacy</a> · <a href="README.md">简体中文</a>
</p>

**Your team moved rehearsal from the west wing to the east wing. Will your assistant remember tomorrow?** MindMem keeps the latest value and its history in a local SQLite database. Open a new session in the same workspace to pick up the correction.

| First session | Next session | A fresh session |
| --- | --- | --- |
| `/mindmem set room = West` | `/mindmem set room = East` | `/mindmem get room` → **East** |

`dsh-mind-mem-plugin` works with [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) in English and Chinese. You can store and look up fields directly without a model key or a separate vector database.

- **Keep project conventions close.** Remember test commands, formatting preferences and decisions in the workspace where you use them.
- **Check the source.** Opt into conversation capture to recall original statements. Imported dialogue keeps speaker labels attached to the exchange.
- **Stay in control.** Inspect, update and forget memories from the terminal. Check the database, take snapshots and validate a restore with the bundled tools.

## Quick start

In the DSH plugin manager, enable custom indexes and add this author-maintained URL under discovery. Search for **MindMem** by `zhiruiai`.

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

To try the plugin separately, open a fresh shell with Node.js 24, Git, DSH and pnpm installed. The repository includes compiled JavaScript. This demo creates a temporary DSH home and uses a fresh process for every command.

```sh
git clone --depth 1 https://github.com/zhiruiai/dsh-livo-mind-mem-plugin.git
cd dsh-livo-mind-mem-plugin
```

**Bash**

```bash
export DSH_HOME="$(mktemp -d)"
dsh headless --dump-config >/dev/null
dsh plugin --profile headless add "link:$PWD"
patch=./headless-admin.patch.yml
dsh headless --patch "$patch" "/mindmem set room = West"
dsh headless --patch "$patch" "/mindmem set room = East"
dsh headless --patch "$patch" "/mindmem get room"
```

<details>
<summary><strong>Windows PowerShell</strong></summary>

```powershell
$env:DSH_HOME = Join-Path $env:TEMP ("mindmem-" + [guid]::NewGuid().ToString("N"))
dsh.cmd headless --dump-config | Out-Null
dsh.cmd plugin --profile headless add "link:$((Get-Location).Path)"
$patch = "./headless-admin.patch.yml"
dsh.cmd headless --patch $patch "/mindmem set room = West"
dsh.cmd headless --patch $patch "/mindmem set room = East"
dsh.cmd headless --patch $patch "/mindmem get room"
```

</details>

The final command should print **`East`**. Keep the same profile, OS user, role and working directory between commands. Close the shell to stop using the demo home. For a lasting install, use a persistent profile and keep the linked checkout in place.

## How it works

MindMem separates current facts from the words that established them. The [DSH plugin](src/harness/plugin.ts) writes after the host confirms a message. The [retriever](src/retrieval) selects relevant state and checks eligible evidence for the current question. The [answer layer](src/answer) rechecks evidence before using it for a direct answer.

This independent TypeScript implementation draws on the [MindMem paper by the Livo team](https://arxiv.org/abs/2611.16223). It uses the host model and implements a subset of the paper's ideas. See the [authors' repository](https://github.com/jiazhicheng7-ctrl/MindMem) for their implementation.

## Benchmarks

On the Chinese [PerLTQA](https://aclanthology.org/2024.sighan-1.18/) dataset, RC45 retrieved the reference record first for **5,420 of 8,593 questions**. That is 1,090 more hits than Mem0 OSS 3.3.1 in raw mode, including a net gain of 1,003 on event questions.

[![PerLTQA retrieval. Top 1, 63.07% vs 50.39%. Top 2, 73.37% vs 70.62%.](docs/rc45-retrieval.svg)](docs/rc45-metrics.json)

Both used the same local BGE model. The full Mem0 comparison reused verified rankings with `infer: false`. A live 958-question rerun matched every ranking. Mem0 was faster in that subset, with a median of 8.98 ms versus 18.02 ms for MindMem. The 95% interval for the top-two difference includes zero.

**End-to-end answers.** With real DSH and local Qwen2.5-1.5B, MindMem scored 13/36 and Mem0 12/36 on a fresh Chinese test set. Both correctly abstained on all 12 unanswerable questions. The one-answer difference is inconclusive. Check the original records before acting on amounts, dates or inferred identities.

[RC45 metrics](docs/rc45-metrics.json) · [Test notes in Chinese](docs/rc45-results.md) · [Earlier LongMemEval and LoCoMo results](bench/international-rc35/README.md)

## Privacy and deletion

- **Storage.** The default file is `mind-mem/memory.sqlite` under the active profile. Protect it and backups as plaintext. Remote answering and embedding providers can receive queries and selected evidence. Use local providers for fully local processing.
- **Isolation.** Web and RPC default to session isolation without a stable identity. Never share a fixed `userId` across multiple users.
- **Deletion.** Forgetting a field also removes fields from the same source and clears **all stored dialogue excerpts and episodes up to that point for the current user and role**, including unrelated topics. Host logs and independent backups require separate handling.

RC45 passed 562 automated tests and CLI and Web checks on DSH 0.2.2-rc.1 and rc.5. Test backups, deletion checkpoints and restores on your target volumes before rollout. One Windows test volume failed the checkpoint with `EXDEV`.

[MIT license](LICENSE) · [Icon set](docs/icons/README.md) · [Configuration guide in Chinese](docs/guide.md) · [Operations in Chinese](OPERATIONS.md) · [Report an issue](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)
