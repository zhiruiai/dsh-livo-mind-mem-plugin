<p align="center">
  <img src="docs/mindmem.svg" width="80" height="80" alt="">
</p>

<h1 align="center">MindMem</h1>

<p align="center">
  <strong>Local memory for DeepSeek Harness</strong><br>
  Pick up where you left off in each project.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> · <a href="#benchmarks">Benchmarks</a> · <a href="#privacy-and-deletion">Privacy</a> · <a href="README.md">中文</a>
</p>

**How do I run the tests here?** You switched from `npm test` to `pnpm test` in `web/`. The service in `api/` still uses `pytest -q`. Open a fresh session in either directory and ask for the same field.

![The command /mindmem get test returns pnpm test in web and pytest -q in api.](docs/workspaces.svg)

These values came from separate [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) processes. The example uses a custom field called `test`. The lookup prints the saved text without running either command.

`dsh-mind-mem-plugin` works in English and Chinese. It stores facts and their sources in a local SQLite database. Direct reads and writes require no model key or separate vector database.

## Quick start

### Install in DSH

Enable custom plugin indexes in the DSH plugin manager. Add the following author-maintained URL on the discovery page. Search for **MindMem**, check that the author is `zhiruiai`, and install it in your chosen profile.

```text
https://raw.githubusercontent.com/zhiruiai/dsh-livo-mind-mem-plugin/main/docs/plugin-index.json
```

In a session that supports native commands, send these lines one at a time. The last command should print **`pnpm test`**. Web sessions are isolated by default. See the [single-user Web configuration](docs/guide.md#让单人-web-profile-跨会话共用记忆) before sharing memory across sessions.

```text
/mindmem set test = npm test
/mindmem set test = pnpm test
/mindmem get test
```

### Try it in a temporary profile

You can also try MindMem directly from source. With Node.js 24, Git, DSH and pnpm installed, open a new terminal and run one of the examples below. The repository includes compiled JavaScript. Each read and write starts a new DSH process.

<details>
<summary><strong>macOS / Linux · Bash</strong></summary>

```bash
git clone --depth 1 https://github.com/zhiruiai/dsh-livo-mind-mem-plugin.git
cd dsh-livo-mind-mem-plugin

export DSH_HOME="$(mktemp -d)"
dsh headless --dump-config >/dev/null
dsh plugin --profile headless add "link:$PWD"
patch="$PWD/headless-admin.patch.yml"

dsh headless --patch "$patch" "/mindmem set test = npm test"
dsh headless --patch "$patch" "/mindmem set test = pnpm test"
dsh headless --patch "$patch" "/mindmem get test"
```

</details>

<details>
<summary><strong>Windows · PowerShell</strong></summary>

```powershell
git clone --depth 1 https://github.com/zhiruiai/dsh-livo-mind-mem-plugin.git
cd dsh-livo-mind-mem-plugin

$env:DSH_HOME = Join-Path $env:TEMP ("mindmem-" + [guid]::NewGuid().ToString("N"))
dsh.cmd headless --dump-config | Out-Null
dsh.cmd plugin --profile headless add "link:$((Get-Location).Path)"
$patch = (Resolve-Path './headless-admin.patch.yml').Path

dsh.cmd headless --patch $patch "/mindmem set test = npm test"
dsh.cmd headless --patch $patch "/mindmem set test = pnpm test"
dsh.cmd headless --patch $patch "/mindmem get test"
```

</details>

**Check isolation.** After you see `pnpm test`, run `cd docs` in the same terminal and repeat just the final command. Expect `No memory for test`. Run `cd ..` and repeat it again. The original value should still be there.

Closing the shell ends the temporary profile selection and leaves its directory on disk. For a lasting install, use a persistent profile and keep the linked checkout in place. [Packaging guide](docs/guide.md#从源码打包) · [Backup and recovery](OPERATIONS.md)

## How it works

A question about the current test command calls for the latest known value. A question about who proposed a change calls for the original exchange. MindMem stores the two separately.

| Task | What happens |
| --- | --- |
| Correct a fact | The [memory store](src/memory) records the new value, time and source. For ordinary chat messages, the [DSH plugin](src/harness/plugin.ts) waits for the host to confirm the message. |
| Trace a decision | In a private profile with conversation capture enabled, [import a transcript](docs/guide.md#导入一段有署名的对话) to preserve speaker labels. A question and its adjacent reply can be retrieved together. |
| Resume in a new session | The [retriever](src/retrieval) checks identity, workspace and role before looking up relevant state and source text. Some [Chinese time and quantity questions](test/composed-evidence.test.mjs) support direct calculation when the necessary facts are clear. |

This independent TypeScript plugin draws on the [MindMem paper by the Livo team](https://arxiv.org/abs/2611.16223). It uses the host model and implements a subset of the paper’s ideas. See the [authors’ repository](https://github.com/jiazhicheng7-ctrl/MindMem) and the [design notes](DESIGN.md).

## Benchmarks

On the Chinese [PerLTQA](https://aclanthology.org/2024.sighan-1.18/) dataset, MindMem RC45 with automatic writes retrieved the reference record first for **5,420 of 8,593 questions**. That is 1,090 more hits than Mem0 OSS in raw mode, with 1,003 of the net gain coming from event questions.

| Metric | MindMem RC45 | Mem0 OSS 3.3.1 |
| --- | ---: | ---: |
| Reference in first result | **63.07%** | 50.39% |
| Reference in first two results | **73.37%** | 70.62% |
| Median retrieval latency on the 958-question live subset | 18.02 ms | **8.98 ms** |

Both used the same local BGE model. The full comparison reused verified Mem0 rankings with `infer: false`. A live 958-question rerun matched those rankings. The public questions were visible during development. The 95% confidence interval for the top-two difference includes zero.

### End-to-end answers

With real DSH and local Qwen2.5-1.5B, MindMem scored **13/36** and Mem0 **12/36** on fresh Chinese questions. Both correctly abstained on all 12 unanswerable questions. Neither answered any of the 12 cross-record calculation questions correctly. The one-answer difference is inconclusive.

[Full comparison in Chinese](docs/rc45-results.md) · [RC45 counts](docs/rc45-metrics.json) · [Earlier LongMemEval and LoCoMo results](bench/international-rc35/README.md)

## Privacy and deletion

- **Storage and isolation.** The default file is `mind-mem/memory.sqlite` under the active profile. Protect the plaintext database and backups. Personal headless sessions use the OS account, profile, working directory, agent preset and role. Avoid sharing a fixed `userId` across Web or RPC users.
- **Model access.** Remote models may receive queries and selected evidence. For fully local processing, use a local answering model and either local embeddings or no vector search.

> [!WARNING]
> **Check the deletion scope first.** `/mindmem forget test` also removes fields from the same source and clears **all stored dialogue excerpts and episodes up to that point for the current user and role**, including unrelated topics. Manage DSH logs and independent backups separately.

**Release status**　`0.13.0-rc.45` is a release candidate. It passed 562 automated tests and CLI and Web checks with DSH `0.2.2-rc.1` and `0.2.2-rc.5`. [Test backup and restore](OPERATIONS.md) on your target volumes before rollout. Check original records before acting on amounts, dates or inferred identities.

---

[MIT license](LICENSE) · [CI](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/actions/workflows/git-runtime.yml) · [Icon set](docs/icons/README.md) · [Report an issue](https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/issues)
