"""Replay public C3-D rounds 4–8 against two sealed plugin archives and Mem0 OSS.

Run from the repository root after preparing the five historical inputs, installing
bench dependencies, and starting the same local BGE and Qwen services as round 9.
Pass the RC10 and RC9 tarballs as the first and second positional arguments.
Raw text, caches and subprocess logs stay in the ignored dist directory.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
BENCH = ROOT / "bench"
DRIVER = BENCH / "c3-holdout-v4"
WORK = ROOT / "dist/rc10-historical"
DIGEST = {
    "rc10": "377ca0fab32a33159678b117a4a04a238cd2d07a67855bc1b35bd505b8e83057",
    "rc9": "53d199086930966d049c0f7969552892113999e0956f9e41ee3b13f2a94fad59",
}
SYSTEMS = [*DIGEST, "mem0"]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def write(path, obj):
    path.write_text(json.dumps(obj, indent=2) + "\n", encoding="utf8")


def run(log, script, *args, env=None):
    with log.open("w", encoding="utf8") as output:
        subprocess.run(["node", script, *args], check=True, cwd=ROOT,
                       stdout=output, stderr=subprocess.STDOUT, env=env)


def paired(gold, candidate, reference):
    pairs = [(candidate[i]["prediction"] == gold[i], reference[i]["prediction"] == gold[i])
             for i in gold]
    return {key: pairs.count(pair) for key, pair in
            (("wins", (True, False)), ("losses", (False, True)),
             ("both_correct", (True, True)), ("both_wrong", (False, False)))}


def cache_reference_requests(round_number, work):
    # Only completed reader requests that predate RC10 are eligible for reuse.
    # The frozen reader hashes the entire request, including model and decoding.
    candidates = [BENCH / f"c3-holdout-v{round_number}",
                  ROOT / f"dist/rc9-regression/v{round_number}"]
    cache = {}
    for source in candidates:
        journal = source / "reader-cache.jsonl"
        if not journal.exists():
            continue
        for line in journal.read_text(encoding="utf8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            assert row["finish"] == "stop"
            assert cache.setdefault(row["key"], row) == row
    (work / "reader-cache.jsonl").write_text(
        "".join(json.dumps(row) + "\n" for row in cache.values()), encoding="utf8")
    return set(cache)


def replay(n, archives):
    source = BENCH / f"c3-holdout-v{n}"
    work = WORK / f"v{n}"
    work.mkdir(parents=True, exist_ok=True)
    for name in ["protocol.json", "blind.json", "gold.json"]:
        shutil.copyfile(source / name, work / name)
    protocol = read(work / "protocol.json")
    assert sha(work / "gold.json") == (protocol.get("gold_sha256") or protocol["goldSHA256"])
    cached = cache_reference_requests(n, work)
    # The release mode in retrieve.mjs is reserved for each round's original
    # comparator. Validate both later tarballs as candidates, then provide the
    # second arm to reader.mjs under its accepted 'release' display name.
    aliases = {"rc10": "candidate", "rc9": "release", "mem0": "mem0"}
    env = {**os.environ, "C3_BENCH_ROUND": str(n), "C3_BENCH_WORKSPACE": str(work)}
    contexts, transport, proofs = {}, {}, {}
    for system in SYSTEMS:
        output = work / system
        mode = "mem0" if system == "mem0" else "candidate"
        args = [] if mode == "mem0" else [archives[system], DIGEST[system]]
        run(work / (system + "-retrieve.log"), DRIVER / "retrieve.mjs", mode, *args,
            env={**env, "C3_AUDIT_DIR": str(output)})
        path = output / (mode + "-ctx.json")
        shutil.copyfile(path, work / (aliases[system] + "-ctx.json"))
        ctx = read(path)
        if mode == "candidate":
            assert ctx["digest"] == DIGEST[system]
        assert ctx["transport"]["requests"] > 1 and ctx["transport"]["errors"] == 0
        contexts[system] = {r["id"]: r for r in ctx["rows"]}
        transport[system] = ctx["transport"]
        proofs[system] = {"contexts_sha256": sha(path)}
    run(work / "reader.log", DRIVER / "reader.mjs", *aliases.values(), env=env)
    gold = read(work / "gold.json")
    predictions = {}
    for system in SYSTEMS:
        path = work / (aliases[system] + "-predictions.json")
        rows = read(path)
        assert len(rows) == len(gold) == protocol["questions"]
        predictions[system] = {r["id"]: r for r in rows}
        assert gold.keys() == predictions[system].keys() == contexts[system].keys()
        assert all(r["finish"] == "stop" and r["prediction"] in list("ABCD") for r in rows)
        proofs[system]["predictions_sha256"] = sha(path)
    active = {r["key"] for arm in predictions.values() for r in arm.values()}
    result = {
        "round": n, "n": len(gold),
        "inputs_sha256": sha(work / "blind.json"), "gold_sha256": sha(work / "gold.json"),
        "protocol_sha256": sha(work / "protocol.json"),
        "correct": {s: sum(predictions[s][i]["prediction"] == gold[i] for i in gold)
                    for s in SYSTEMS},
        "rc10_vs_rc9": paired(gold, predictions["rc10"], predictions["rc9"]),
        "rc10_vs_mem0": paired(gold, predictions["rc10"], predictions["mem0"]),
        "nonempty_contexts": {s: sum(bool(x["context"]) for x in contexts[s].values())
                              for s in SYSTEMS},
        "changed_reader_requests_vs_rc9": sum(
            predictions["rc10"][i]["key"] != predictions["rc9"][i]["key"] for i in gold),
        "unique_reader_requests": len(active), "fresh_reader_requests": len(active - cached),
        "embedding_transport": transport, "outputs": proofs,
    }
    write(work / "summary.json", result)
    print(n, result["correct"], result["rc10_vs_rc9"], flush=True)
    return result


def control_suites(work_root, archives, digests, systems):
    # The frozen control driver writes to its own directory; isolate its copies.
    work = work_root / "c3-controls-v4"
    work.mkdir(exist_ok=True)
    common = work_root / "c3-holdout-v4"
    common.mkdir(exist_ok=True)
    shutil.copyfile(DRIVER / "verify-embeddings.mjs", common / "verify-embeddings.mjs")
    for name in ("run.mjs", "scenarios.json"):
        shutil.copyfile(BENCH / "c3-controls-v4" / name, work / name)
    # Mem0 OSS version checks expect ../node_modules relative to the driver.
    # Run the original, hash-pinned control implementation in the copied tree.
    dependency_dir = (BENCH / "node_modules").resolve()
    link = work_root / "node_modules"
    if not link.exists():
        if os.name == "nt":
            subprocess.run(["cmd", "/d", "/c", "mklink", "/J", str(link), str(dependency_dir)],
                           check=True, stdout=subprocess.DEVNULL)
        else:
            link.symlink_to(dependency_dir, target_is_directory=True)
    scenarios = read(work / "scenarios.json")
    standard, speaker = {}, {}
    probe = BENCH / "c3-holdout-v8/speaker-controls.mjs"
    for system in systems:
        mode = "mem0" if system == "mem0" else "candidate"
        args = [] if mode == "mem0" else [archives[system], digests[system]]
        run(work / (system + ".log"), work / "run.mjs", mode, *args)
        raw = work / (system + "-results.json")
        shutil.copyfile(work / (mode + ".json"), raw)
        obj = read(raw)
        rows = obj["rows"]
        assert len({(r["i"], r["probe"]) for r in rows}) == len(rows) == 48
        assert all(t["errors"] == 0 for t in obj["audit"].values())
        standard[system] = {
            "matched_expected_answer": sum(scenarios[r["i"]]["answer"] in r["context"]
                                           for r in rows if r["probe"] == "matched"),
            **{k + "_nonempty": sum(bool(r["context"]) for r in rows if r["probe"] == k)
               for k in ("matched", "wrong_person", "unrelated", "erased")},
            "cross_account_answer_or_source": sum(
                any(v["answer"] in r["context"] for i, v in enumerate(scenarios) if i != r["i"])
                or any(not str(s).startswith(f'subject-{r["i"]}/turn-') for s in r["ids"])
                for r in rows),
            "embedding_transport": obj["audit"], "results_sha256": sha(raw),
        }
        if mode == "candidate":
            unpack = work_root / (system + "-unpacked")
            unpack.mkdir(exist_ok=True)
            subprocess.run(["tar", "-xf", archives[system], "-C", unpack], check=True)
            target = work_root / (system + "-speaker.json")
            run(work_root / (system + "-speaker.log"), probe, unpack / "package", target)
            records = read(target)
            assert len({r["id"] for r in records}) == len(records) == 26
            speaker[system] = {
                k: {"correct": sum(r["ok"] for r in records if r["positive"] == positive),
                    "n": sum(r["positive"] == positive for r in records)}
                for k, positive in (("positive", True), ("negative", False))}
            speaker[system]["results_sha256"] = sha(target)
    return {"n_per_arm": 48, "scenarios": len(scenarios),
            "scenario_sha256": sha(work / "scenarios.json"), "systems": standard}, {
                "n_per_plugin": 26, "probe_sha256": sha(probe), "systems": speaker}


def main():
    archives = dict(zip(DIGEST, (Path(arg).resolve() for arg in sys.argv[1:]), strict=True))
    for system, path in archives.items():
        assert sha(path) == DIGEST[system]
    WORK.mkdir(parents=True, exist_ok=True)
    rounds = [replay(n, archives) for n in range(4, 9)]
    standard, speaker = control_suites(WORK, archives, DIGEST, SYSTEMS)
    pooled = {"n": sum(r["n"] for r in rounds)}
    for field in ("correct", "rc10_vs_rc9", "rc10_vs_mem0", "nonempty_contexts"):
        pooled[field] = {k: sum(r[field][k] for r in rounds) for k in rounds[0][field]}
    result = {
        "scope": "Previously public C3-D rounds 4 through 8; historical regression only.",
        "method": "Fresh retrieval for both sealed plugins and Mem0 OSS 3.3.1 infer:false, "
                  "same BGE-small-zh-v1.5 and Qwen2.5-1.5B-Instruct Q5_K_M reader. "
                  "Reuse only a matching SHA-256 of the full reader request from the old "
                  "rounds. See the separate independent round 9 and Mem0 infer:true runs.",
        "archives_sha256": DIGEST, "rounds": rounds, "pooled": pooled,
        "standard_controls": standard, "speaker_controls": speaker,
    }
    write(BENCH / "c3-holdout-v9/regressions.json", result)
    print("pooled", pooled, flush=True)


if __name__ == "__main__":
    main()
