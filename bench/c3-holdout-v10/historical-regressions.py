"""Replay released C3-D rounds 4–9 from the sealed RC11 npm package.

Run from the repository root with local BGE and Qwen services, the prepared
historical inputs, and the RC10 historical driver outputs in dist/rc10-historical.
Arguments are the RC11 archive, its published SHA-256, then the RC10 archive.
"""
import json
import os
import runpy
import shutil
import sys
from math import comb
from pathlib import Path


BENCH = Path(__file__).resolve().parents[1]
ROOT = BENCH.parent
OUT = ROOT / "dist/rc11-historical"
DRIVER = BENCH / "c3-holdout-v4"
PRIOR = ROOT / "dist/rc10-historical"
BASE = runpy.run_path(str(BENCH / "c3-holdout-v9/historical-regressions.py"))
read, write, run = (BASE[k] for k in ("read", "write", "run"))
sha, paired = BASE["sha"], BASE["paired"]
ARMS = ("rc11", "rc10", "mem0")
RC10_SHA = BASE["DIGEST"]["rc10"]


def by_id(path, field=None):
    blob = read(path)
    rows = blob[field] if field else blob
    records = {r["id"]: r for r in rows}
    assert len(records) == len(rows)
    return records


def rate_group(ids, gold, predictions, contexts):
    group = {i: gold[i] for i in ids}
    return {
        "n": len(group),
        "correct": {s: sum(predictions[s][i]["prediction"] == group[i] for i in group)
                    for s in ARMS},
        "with_evidence": {s: sum(bool(contexts[s][i]["context"]) for i in group) for s in ARMS},
        "rc11_vs_rc10": paired(group, predictions["rc11"], predictions["rc10"]),
        "rc11_vs_mem0": paired(group, predictions["rc11"], predictions["mem0"]),
    }


def replay(n, archive, digest, previous_report):
    source = BENCH / f"c3-holdout-v{n}"
    work = OUT / f"v{n}"
    work.mkdir(exist_ok=True)
    for name in ("protocol.json", "blind.json", "gold.json"):
        shutil.copyfile(source / name, work / name)
    protocol = read(work / "protocol.json")
    assert sha(work / "gold.json") == (protocol.get("gold_sha256") or protocol["goldSHA256"])
    gold = read(work / "gold.json")
    archive_dir = PRIOR / f"v{n}" if n <= 8 else source
    previous = next((r for r in previous_report["rounds"] if r["round"] == n), None)
    outputs = {}
    contexts, predictions = {}, {}
    seed = {}
    for system, alias in (("rc10", "candidate"), ("mem0", "mem0")):
        cp = archive_dir / (alias + "-ctx.json")
        pp = archive_dir / (alias + "-predictions.json")
        proof = {"contexts_sha256": sha(cp), "predictions_sha256": sha(pp)}
        if previous:
            assert previous["outputs"][system] == proof
        if system == "rc10":
            assert read(cp)["digest"] == RC10_SHA
        outputs[system] = proof
        contexts[system] = by_id(cp, "rows")
        predictions[system] = by_id(pp)
        for r in predictions[system].values():
            row = {k: r[k] for k in ("key", "prediction", "finish")}
            assert row["finish"] == "stop" and seed.setdefault(r["key"], row) == row
    (work / "reader-cache.jsonl").write_text(
        "".join(json.dumps(row) + "\n" for row in seed.values()), encoding="utf8")
    env = {**os.environ, "C3_BENCH_ROUND": str(n), "C3_BENCH_WORKSPACE": str(work),
           "C3_AUDIT_DIR": str(work)}
    run(work / "retrieve.log", DRIVER / "retrieve.mjs", "candidate", archive, digest, env=env)
    run(work / "reader.log", DRIVER / "reader.mjs", "candidate", env=env)
    cp, pp = work / "candidate-ctx.json", work / "candidate-predictions.json"
    obj = read(cp)
    assert obj["digest"] == digest and obj["transport"]["errors"] == 0
    assert obj["transport"]["requests"] > 1 and len(gold) == protocol["questions"]
    contexts["rc11"], predictions["rc11"] = by_id(cp, "rows"), by_id(pp)
    outputs["rc11"] = {"contexts_sha256": sha(cp), "predictions_sha256": sha(pp)}
    assert all(contexts[s].keys() == predictions[s].keys() == gold.keys() for s in ARMS)
    assert all(r["finish"] == "stop" and r["prediction"] in list("ABCD")
               for arm in predictions.values() for r in arm.values())
    active = {r["key"] for r in predictions["rc11"].values()}
    empty = [i for i in gold if not contexts["rc10"][i]["context"]]
    result = {
        "round": n, **rate_group(gold, gold, predictions, contexts),
        "rc10_empty_became_nonempty": sum(bool(contexts["rc11"][i]["context"]) for i in empty),
        "rc10_nonempty_became_empty": sum(
            not contexts["rc11"][i]["context"] and bool(contexts["rc10"][i]["context"]) for i in gold),
        "changed_requests_vs_rc10": sum(
            predictions["rc11"][i]["key"] != predictions["rc10"][i]["key"] for i in gold),
        "fresh_reader_requests": len(active - seed.keys()), "rc11_embedding_transport": obj["transport"],
        "inputs_sha256": sha(work / "blind.json"), "gold_sha256": sha(work / "gold.json"),
        "protocol_sha256": sha(work / "protocol.json"), "outputs": outputs,
    }
    if n == 9:
        # Partition prior empty contexts by the number of original lines
        # actually captured. No question wording or answer is used in grouping.
        def bucket(i):
            return min(2, contexts["rc10"][i]["stored"])
        result["previously_empty"] = {
            "all": rate_group(empty, gold, predictions, contexts),
            **{label: rate_group([i for i in empty if bucket(i) == value], gold, predictions, contexts)
               for value, label in enumerate(("none_stored", "one_stored", "two_or_more_stored"))},
        }
    print(n, result["correct"], "previously empty now retrieved", result["rc10_empty_became_nonempty"],
          flush=True)
    write(work / "summary.json", result)
    return result


def pool(rounds):
    pooled = {"n": sum(r["n"] for r in rounds)}
    for key in ("correct", "with_evidence", "rc11_vs_rc10", "rc11_vs_mem0"):
        pooled[key] = {s: sum(r[key][s] for r in rounds) for s in rounds[0][key]}
    for key in ("rc11_vs_rc10", "rc11_vs_mem0"):
        wins, losses = (pooled[key][name] for name in ("wins", "losses"))
        discordant = wins + losses
        tail = sum(comb(discordant, k) for k in range(min(wins, losses) + 1))
        pooled[key]["two_sided_exact_mcnemar_p"] = min(1.0, 2 * tail / (2 ** discordant))
    return pooled


def main():
    archive, digest, comparator = sys.argv[1:]
    archives = {"rc11": Path(archive).resolve(), "rc10": Path(comparator).resolve()}
    digests = {"rc11": digest, "rc10": RC10_SHA}
    assert all(sha(archives[s]) == digests[s] for s in archives)
    OUT.mkdir(parents=True, exist_ok=True)
    old_report = BENCH / "c3-holdout-v9/regressions.json"
    rounds = [replay(n, archives["rc11"], digest, read(old_report)) for n in range(4, 10)]
    standard, speaker = BASE["control_suites"](OUT, archives, digests, ARMS)
    probe = BENCH / "c3-holdout-v10/followup-controls.mjs"
    followups = {}
    for system in archives:
        raw = OUT / (system + "-followups.json")
        run(OUT / (system + "-followups.log"), probe, OUT / (system + "-unpacked/package"), raw)
        rows = read(raw)
        followups[system] = {category: {
            "n": sum(r["category"] == category for r in rows),
            "correct": sum(r["category"] == category and r["ok"] for r in rows),
        } for category in sorted({r["category"] for r in rows})}
        followups[system]["results_sha256"] = sha(raw)
    report = {
        "scope": "Rounds 4–9 are prior public C3-D scenes for RC11. The new independent sample is round 10.",
        "method": "Real RC11 retrieval on every scene. Hash-verified archived RC10 and Mem0 OSS 3.3.1 "
                  "infer:false retrieval from rounds 4–8; round 9 uses its published benchmark arms. "
                  "For RC11, only identical complete reader requests can reuse an earlier prediction. "
                  "The local Qwen reader receives all other requests. All three arms rerun standard "
                  "controls; speaker and handwritten follow-up probes compare the two sealed plugins.",
        "archives_sha256": digests, "rc10_reference_report_sha256": sha(old_report),
        "discarded_retrieval_attempt_logs": [
            {"round": int(p.parent.name[1:]), "sha256": sha(p)}
            for p in sorted(OUT.glob("v*/retrieve-first-attempt.log"))
        ],
        "rounds": rounds, "pooled_rounds_4_to_8": pool(rounds[:-1]), "pooled_rounds_4_to_9": pool(rounds),
        "standard_controls": standard, "speaker_controls": speaker,
        "handwritten_followups": {"probe_sha256": sha(probe), "systems": followups},
    }
    write(BENCH / "c3-holdout-v10/regressions.json", report)
    print("pooled", report["pooled_rounds_4_to_9"], flush=True)


if __name__ == "__main__":
    main()
