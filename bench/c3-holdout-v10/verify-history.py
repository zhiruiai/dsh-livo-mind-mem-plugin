"""Compare all 672 historical RC12 retrievals with the already measured RC11.

First rebuild dist/rc11-historical as described in HISTORICAL.md. Then pass
the RC12 archive and SHA-256 followed by the RC11 archive. All raw data stays
under dist. Existing Qwen predictions are used only for identical request hashes.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


SUITE = Path(__file__).resolve().parent
ROOT = SUITE.parents[1]
DRIVER = SUITE.parent / "c3-holdout-v4"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def rows(path, key=None):
    blob = read(path)
    records = blob[key] if key else blob
    indexed = {r["id"]: r for r in records}
    assert len(records) == len(indexed)
    return indexed


def replay(previous, archive, digest, prior_digest, candidate="rc12", baseline="rc11"):
    n = previous["round"]
    reference = ROOT / "dist" / (baseline + "-historical") / f"v{n}"
    work = ROOT / "dist" / (candidate + "-historical") / f"v{n}"
    work.mkdir(parents=True, exist_ok=True)
    for name, field in (("blind.json", "inputs_sha256"), ("gold.json", "gold_sha256"),
                        ("protocol.json", "protocol_sha256")):
        assert sha(reference / name) == previous[field]
        shutil.copyfile(reference / name, work / name)
    pp, cp = reference / "candidate-predictions.json", reference / "candidate-ctx.json"
    proof = previous["outputs"][baseline]
    assert sha(pp) == proof["predictions_sha256"] and sha(cp) == proof["contexts_sha256"]
    assert read(cp)["digest"] == prior_digest
    old_context, old = rows(cp, "rows"), rows(pp)
    cache = {}
    for r in old.values():
        record = {k: r[k] for k in ("key", "prediction", "finish")}
        assert r["finish"] == "stop" and cache.setdefault(r["key"], record) == record
    (work / "reader-cache.jsonl").write_text(
        "".join(json.dumps(r) + "\n" for r in cache.values()), encoding="utf8")
    env = {**os.environ, "C3_BENCH_ROUND": str(n), "C3_BENCH_WORKSPACE": str(work),
           "C3_AUDIT_DIR": str(work)}
    for tool, options in (("retrieve", ["candidate", archive, digest]), ("reader", ["candidate"])):
        with (work / (tool + ".log")).open("w", encoding="utf8") as log:
            subprocess.run(["node", DRIVER / (tool + ".mjs"), *options], cwd=ROOT, env=env,
                           check=True, stdout=log, stderr=subprocess.STDOUT)
    pp, cp = work / "candidate-predictions.json", work / "candidate-ctx.json"
    ctx = read(cp)
    assert ctx["digest"] == digest and ctx["transport"]["errors"] == 0 and ctx["transport"]["requests"] > 1
    actual, new_context = rows(pp), rows(cp, "rows")
    gold = read(work / "gold.json")
    assert gold.keys() == actual.keys() == new_context.keys() == old.keys() == old_context.keys()
    assert all(r["finish"] == "stop" and r["prediction"] in list("ABCD") for r in actual.values())
    data = dict(
        round=n, n=len(gold), protocol_sha256=previous["protocol_sha256"],
        identical_source_id_lists=sum(old_context[i]["ids"] == new_context[i]["ids"] for i in gold),
        identical_contexts=sum(old_context[i]["context"] == new_context[i]["context"] for i in gold),
        identical_all_retrieval_fields=sum(old_context[i] == new_context[i] for i in gold),
        identical_same_case_reader_request=sum(old[i]["key"] == actual[i]["key"] for i in gold),
        identical_predictions=sum(old[i]["prediction"] == actual[i]["prediction"] for i in gold),
        mem0_raw_correct=previous["correct"]["mem0"],
        newly_evaluated_unique_reader_requests=len({r["key"] for r in actual.values()} - cache.keys()),
        embedding_transport=ctx["transport"], contexts_sha256=sha(cp), predictions_sha256=sha(pp),
    )
    data[candidate + "_correct"] = sum(actual[i]["prediction"] == gold[i] for i in gold)
    data[baseline + "_correct"] = sum(old[i]["prediction"] == gold[i] for i in gold)
    data[baseline + "_outputs"] = proof
    assert data[baseline + "_correct"] == previous["correct"][baseline] and len(gold) == previous["n"]
    print(n, data["identical_same_case_reader_request"], "/", len(gold), flush=True)
    return data


def main():
    pkg, digest, ref = sys.argv[1:]
    archive, prior_archive = Path(pkg).resolve(), Path(ref).resolve()
    previous_path = SUITE / "regressions.json"
    previous = read(previous_path)
    prior_digest = previous["archives_sha256"]["rc11"]
    assert sha(archive) == digest and sha(prior_archive) == prior_digest
    results = [replay(r, archive, digest, prior_digest) for r in previous["rounds"]]
    assert [r["round"] for r in results] == list(range(4, 10))
    keys = ("n", "identical_source_id_lists", "identical_contexts", "identical_all_retrieval_fields",
            "identical_same_case_reader_request", "identical_predictions", "rc12_correct",
            "rc11_correct", "mem0_raw_correct", "newly_evaluated_unique_reader_requests")
    total = {key: sum(r[key] for r in results) for key in keys}
    assert total["n"] == 672
    report = {
        "scope": "Public C3-D rounds 4 through 9; 672 historical scenes.",
        "method": "Fresh ingestion and retrieval from sealed RC12. Verify inputs and RC11 outputs "
                  "against its published report. Compare source IDs, quoted text, all retrieval "
                  "fields, and complete Qwen reader request hashes for each individual scene. "
                  "Reuse only identical requests, score against the original official answers.",
        "rc12_sha256": digest, "rc11_sha256": prior_digest, "rc11_report_sha256": sha(previous_path),
        "rounds": results, "pooled": total,
    }
    (SUITE / "rc12-history.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
    print(total, flush=True)


if __name__ == "__main__":
    main()
